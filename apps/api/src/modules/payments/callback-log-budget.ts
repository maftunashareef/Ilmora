import { failureAddress } from '../../common/ip'

/**
 * Callbacks that did not prove they come from the provider (wrong password, bad signature, unknown order) are logged
 * without their body and at most `perMinute` times a minute per address — so nobody can fill the disk through the
 * public callback URLs (security review 10.11 №11). Per process; the provider's own traffic is never limited.
 */
export class CallbackLogBudget {
  private readonly seen = new Map<string, { count: number; until: number }>()
  constructor(private readonly perMinute = 20) {}

  allow(ip: string | undefined, now = Date.now()): boolean {
    const key = ip ?? 'unknown'
    const rec = this.seen.get(key)
    if (!rec || rec.until <= now) {
      if (this.seen.size > 10_000) this.seen.clear()
      this.seen.set(key, { count: 1, until: now + 60_000 })
      return true
    }
    rec.count += 1
    return rec.count <= this.perMinute
  }
}

/**
 * Failed callback sign-ins per address (16.12 №3): past `maxFailures` wrong passwords within `windowMs` the address is
 * refused without its password being checked until the window ends, so a leaked or weak key cannot be guessed at speed
 * through the public callback URL. Per process, like CallbackLogBudget; a correct password never counts. IPv6 counts by
 * /64. In production the allowlist answers first, so this is the defence for development, staging and an empty list.
 */
export class FailedAuthLimiter {
  private readonly failures = new Map<string, { count: number; until: number }>()
  constructor(private readonly maxFailures = 20, private readonly windowMs = 10 * 60_000) {}

  blocked(ip: string | undefined, now = Date.now()): boolean {
    const rec = this.failures.get(failureAddress(ip))
    return !!rec && rec.until > now && rec.count >= this.maxFailures
  }

  fail(ip: string | undefined, now = Date.now()): void {
    const key = failureAddress(ip)
    const rec = this.failures.get(key)
    if (!rec || rec.until <= now) {
      // Expired entries go; live blocks stay (clearing everything would lift them).
      if (this.failures.size > 10_000) for (const [k, v] of this.failures) if (v.until <= now) this.failures.delete(k)
      this.failures.set(key, { count: 1, until: now + this.windowMs })
      return
    }
    rec.count += 1
  }
}

/** Logs kept: the provider's own calls 90 days (disputes, reconciliation), unproven ones a week. */
export const CALLBACK_LOG_DAYS = 90
export const UNPROVEN_CALLBACK_LOG_DAYS = 7
