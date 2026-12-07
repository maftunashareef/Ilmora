import { hmacSha256, safeEqual } from '../../common/crypto'

/**
 * The center's live code (Жавохир, хвосты ТЗ 03.11, находки 23.11; ТЗ 18.11, 12.3): a code on the center's screen that
 * changes every LIVE_STEP_SECONDS, instead of the standing code printed on a poster. A photo of a poster lets a student
 * check in from home at a center without a location; a photo of the screen is dead within two steps.
 *
 * Code: `<center id>.<step>.<mac>` — step = whole LIVE_STEP_SECONDS since the epoch, mac = the first 12 hex characters of
 * HMAC(center key, `<center id>.<step>`). The current and the previous step are accepted (a scan at the edge of a step).
 * The center key is derived from the server key (CENTER_CODE_KEY) and the center's key version: nothing secret is
 * stored in the database, and «Сменить код» (a new version) voids every code the center has shown. The live code does
 * not contain the standing code: a photo of the screen gives nothing that lasts.
 */
export const LIVE_STEP_SECONDS = 20
const MAC_LENGTH = 12
const LIVE = /^([A-Za-z0-9_-]{8,64})\.(\d{1,12})\.([0-9a-f]{12})$/

export interface LiveCode { centerId: string; step: number; mac: string }

export const liveStep = (now: Date): number => Math.floor(now.getTime() / 1000 / LIVE_STEP_SECONDS)

const centerKey = (serverKey: string, centerId: string, version: number): string => hmacSha256(serverKey, `center-code:${centerId}:${version}`)

const mac = (serverKey: string, centerId: string, version: number, step: number): string => hmacSha256(centerKey(serverKey, centerId, version), `${centerId}.${step}`).slice(0, MAC_LENGTH)

/** The code the center's screen shows now. */
export function liveCode(serverKey: string, center: { id: string; checkInKeyVersion: number }, now: Date): string {
  const step = liveStep(now)
  return `${center.id}.${step}.${mac(serverKey, center.id, center.checkInKeyVersion, step)}`
}

/** A scanned value in the live format, or null (a standing code has no dots). */
export function parseLiveCode(code: string): LiveCode | null {
  const m = LIVE.exec(code)
  return m ? { centerId: m[1], step: Number(m[2]), mac: m[3] } : null
}

/** Signed with this center's current key and shown in the current or the previous step. */
export function verifyLiveCode(serverKey: string, center: { id: string; checkInKeyVersion: number }, code: LiveCode, now: Date): boolean {
  if (code.centerId !== center.id) return false
  const step = liveStep(now)
  if (code.step !== step && code.step !== step - 1) return false
  return safeEqual(code.mac, mac(serverKey, center.id, center.checkInKeyVersion, code.step))
}

/** When the code shown now stops being accepted, and how long until the screen should fetch the next one. */
export function liveTiming(now: Date): { expiresAt: Date; refreshInSec: number } {
  const step = liveStep(now)
  const nextStepMs = (step + 1) * LIVE_STEP_SECONDS * 1000
  return { expiresAt: new Date((step + 2) * LIVE_STEP_SECONDS * 1000), refreshInSec: Math.max(1, Math.ceil((nextStepMs - now.getTime()) / 1000)) }
}
