import { describe, expect, it } from 'vitest'
import { ownFileHref, safeHref } from './safeHref'

describe('safeHref (security review 19.11, №3)', () => {
  it('lets through https to a named host and paths on this site', () => {
    expect(safeHref('https://youtube.com/watch?v=1')).toBe('https://youtube.com/watch?v=1')
    expect(safeHref('/ru/centers/x')).toBe('/ru/centers/x')
  })
  it.each(['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,x', '//evil.example', '/\\evil.example', 'http://example.com', 'https://127.0.0.1/x', 'https://user:pw@example.com', 'ftp://example.com', '', null, undefined])('refuses %s', (u) => {
    expect(safeHref(u as string)).toBeNull()
  })
})

describe('ownFileHref', () => {
  const base = 'https://s3.uzcstorage.uz/ilmora-media/'
  it('takes files from our storage or our site only', () => {
    expect(ownFileHref('https://s3.uzcstorage.uz/ilmora-media/a/b.pdf', base)).toBe('https://s3.uzcstorage.uz/ilmora-media/a/b.pdf')
    expect(ownFileHref('/media/guide.pdf', base)).toBe('/media/guide.pdf')
  })
  it.each(['https://s3.uzcstorage.uz/other-bucket/b.pdf', 'https://s3.uzcstorage.uz/ilmora-media-evil/b.pdf', 'https://evil.example/ilmora-media/b.exe', '//evil.example/x', 'javascript:alert(1)'])('refuses %s', (u) => {
    expect(ownFileHref(u, base)).toBeNull()
  })
  it('without a configured storage only site paths pass', () => {
    expect(ownFileHref('https://s3.uzcstorage.uz/ilmora-media/a.pdf', '')).toBeNull()
  })
})
