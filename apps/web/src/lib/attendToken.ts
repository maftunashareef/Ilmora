/**
 * The token of a lesson QR (`/attend/:sessionId?t=…`) is kept in this tab's memory only (security review 19.11, №12):
 * it is taken out of the address as soon as it is read, and the way through sign-in carries the bare
 * `/attend/:sessionId`. Sign-in is a client-side navigation, so the token is still here when the page comes back; after a
 * reload or in another tab it is gone and the student scans the QR again.
 */
let held: { sessionId: string; token: string } | null = null

export const attendToken = {
  remember(sessionId: string, token: string) { if (sessionId && token) held = { sessionId, token } },
  /** The token held for this session, or '' (a token of another lesson is never handed out). */
  get(sessionId: string): string { return held && held.sessionId === sessionId ? held.token : '' },
  forget() { held = null },
}

/** Drop `t` from the address bar without a navigation; other query parameters stay. */
export function stripTokenFromAddress() {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  if (!url.searchParams.has('t')) return
  url.searchParams.delete('t')
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
}
