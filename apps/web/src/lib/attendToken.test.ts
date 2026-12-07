import { afterEach, describe, expect, it } from 'vitest'
import { attendToken } from './attendToken'

describe('attendToken (security review 19.11, №12)', () => {
  afterEach(() => attendToken.forget())
  it('hands the token back only for the same lesson', () => {
    attendToken.remember('s-1', 'tok')
    expect(attendToken.get('s-1')).toBe('tok')
    expect(attendToken.get('s-2')).toBe('')
  })
  it('forgets it', () => {
    attendToken.remember('s-1', 'tok')
    attendToken.forget()
    expect(attendToken.get('s-1')).toBe('')
  })
  it('ignores an empty token', () => {
    attendToken.remember('s-1', '')
    expect(attendToken.get('s-1')).toBe('')
  })
})
