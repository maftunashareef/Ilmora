'use client'
/**
 * The token of a center's invitation (ТЗ 2026-11-18, 4.3) while the student signs in or registers. It comes in the
 * link's fragment (#…), never in the path or the query, so no server log or Referer sees it; the page takes it out of the
 * address bar at once and keeps it here — in memory, and in this tab's sessionStorage so a sign-in on the way survives —
 * until the invitation is accepted or found not to work. Never in `next=`.
 */
const KEY = 'ilmora:center-invite'
const TOKEN = /^[A-Za-z0-9_-]{20,120}$/
/**
 * The token is bound to the account that was signed in when it was taken, or to nobody (security review 20.11, №5): when
 * another account signs in in this tab — after a sign-out or a forced one — the invitation is dropped; one taken while
 * signed out goes to whoever signs in first (that is how a student accepts it: open the link, then sign in or register).
 */
interface Kept { token: string; owner: string | null }
let memory: Kept | null = null
/** Who is signed in now, as the store last said (null: nobody, or not known yet). */
let viewer: string | null = null

const OWNER_KEY = 'ilmora:center-invite-owner'

const read = (): Kept | null => {
  try {
    const token = sessionStorage.getItem(KEY)
    return token ? { token, owner: sessionStorage.getItem(OWNER_KEY) || null } : null
  } catch { return null }
}
const keep = (k: Kept | null) => {
  memory = k
  try {
    if (!k) { sessionStorage.removeItem(KEY); sessionStorage.removeItem(OWNER_KEY); return }
    sessionStorage.setItem(KEY, k.token)
    if (k.owner) sessionStorage.setItem(OWNER_KEY, k.owner); else sessionStorage.removeItem(OWNER_KEY)
  } catch { /* private mode: memory only */ }
}
const kept = (): Kept | null => { const k = memory ?? read(); return k && TOKEN.test(k.token) ? k : null }

export const pendingInvite = {
  /** Takes the token from the fragment, or returns the one already kept. `stripHash` then clears the address bar. */
  take(): string | null {
    if (typeof window === 'undefined') return null
    const fromHash = window.location.hash.slice(1)
    if (fromHash && TOKEN.test(fromHash)) keep({ token: fromHash, owner: viewer })
    return kept()?.token ?? null
  },
  /**
   * Takes the fragment out of the address bar and the history entry. Call it after the router has settled (Next.js
   * writes its own copy of the opening URL, fragment included, in an effect after the page's own effects).
   */
  stripHash() {
    if (typeof window === 'undefined' || !window.location.hash) return
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`)
  },
  has(): boolean {
    if (typeof window === 'undefined') return false
    return !!kept()
  },
  /**
   * The store tells who is signed in (applyAuth). An account other than the one that took the invitation drops it; the
   * first account to sign in after an invitation taken while signed out becomes its owner.
   */
  signedIn(userId: string | null) {
    viewer = userId
    if (!userId || typeof window === 'undefined') return
    const k = kept()
    if (!k) return
    if (k.owner === null) keep({ token: k.token, owner: userId })
    else if (k.owner !== userId) keep(null)
  },
  clear() {
    keep(null)
  },
}
