import type { ThrottlerOptions } from '@nestjs/throttler'
import type { Env } from '../config/env'
import { failureAddress } from './ip'
import { isAuthThrottled, isLoginThrottled, isRegisterThrottled, isSessionThrottled } from './decorators'

const byIp = (req: Record<string, unknown>) => `ip:${(req as { ip?: string }).ip ?? 'unknown'}`
/** Password sign-ins: IPv6 by /64, so one customer's block is one address (16.12 №2). */
const byLoginNetwork = (req: Record<string, unknown>) => `ip:${failureAddress((req as { ip?: string }).ip)}`

/** The API's request limits (core.module.ts); the tracker of each comes from AppThrottlerGuard unless set here. */
export const throttlers = (env: Env): ThrottlerOptions[] => [
  { name: 'default', ttl: 60_000, limit: env.RATE_LIMIT_DEFAULT_PER_MINUTE },
  // Strict limit only for routes marked @AuthThrottle(); without skipIf it would count every request in the API.
  { name: 'auth', ttl: 60_000, limit: env.RATE_LIMIT_AUTH_PER_MINUTE, blockDuration: 5 * 60_000, skipIf: (ctx) => !isAuthThrottled(ctx) },
  // The session refresh is counted per session by «auth»; per address only this wide limit, against bulk guessing of
  // refresh values. No block: a busy classroom recovers within the minute (security review 10.11 №19).
  { name: 'refreshIp', ttl: 60_000, limit: env.RATE_LIMIT_REFRESH_PER_IP_MINUTE, skipIf: (ctx) => !isSessionThrottled(ctx), getTracker: byIp },
  // Password sign-ins from one address, all logins together (№75): wide and without a block — a center on one Wi-Fi.
  { name: 'loginIp', ttl: 60_000, limit: env.RATE_LIMIT_LOGIN_PER_IP_MINUTE, skipIf: (ctx) => !isLoginThrottled(ctx), getTracker: byLoginNetwork },
  // New accounts from one address per hour and per day (cybersecurity check 9.4, Н-4); only routes marked @RegisterThrottle().
  { name: 'registerHour', ttl: 3_600_000, limit: env.RATE_LIMIT_REGISTER_PER_IP_HOUR, skipIf: (ctx) => !isRegisterThrottled(ctx), getTracker: byIp },
  { name: 'registerDay', ttl: 86_400_000, limit: env.RATE_LIMIT_REGISTER_PER_IP_DAY, skipIf: (ctx) => !isRegisterThrottled(ctx), getTracker: byIp },
]
