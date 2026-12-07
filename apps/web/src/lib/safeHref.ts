import { isSafeExternalUrl } from '@ilmora/shared'

/**
 * Links that teachers and centers save (materials, videos, external courses) are opened from ILMORA's own buttons, so
 * only plain addresses are let through (security review 19.11, №3): a path on this site, or https to a named host.
 * `javascript:`, `data:`, `//other-site`, http and IP addresses are not.
 */
export function safeHref(url: string | null | undefined): string | null {
  if (!url) return null
  if (isSitePath(url)) return url
  return isSafeExternalUrl(url) ? url : null
}

/** A path on this site: one leading slash, never `//host` or `/\host` (both are read as another host). */
const isSitePath = (url: string) => /^\/(?![/\\])/.test(url)

/** The public media storage (NEXT_PUBLIC_MEDIA_BASE_URL), with a trailing slash; '' when not configured. */
const MEDIA_BASE = (() => {
  const raw = process.env.NEXT_PUBLIC_MEDIA_BASE_URL
  if (!raw) return ''
  try { const u = new URL(raw); return `${u.origin}${u.pathname.replace(/\/$/, '')}/` } catch { return '' }
})()

/** A file is downloaded only from our own storage or our own site (№3): never a «Download» button to someone else's file. */
export function ownFileHref(url: string | null | undefined, mediaBase = MEDIA_BASE): string | null {
  if (!url) return null
  if (isSitePath(url)) return url
  if (!mediaBase) return null
  try {
    const u = new URL(url)
    return u.href.startsWith(mediaBase) && !u.username && !u.password ? url : null
  } catch { return null }
}
