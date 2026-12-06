import { describe, expect, it } from 'vitest'
import { renderDisabled } from '../src/render-flag'

describe('renderDisabled (?norender test-harness flag)', () => {
  it('is off by default and for unrelated params', () => {
    expect(renderDisabled('')).toBe(false)
    expect(renderDisabled('?bots=3')).toBe(false)
  })
  it('turns on for ?norender=1 and a bare ?norender', () => {
    expect(renderDisabled('?norender=1')).toBe(true)
    expect(renderDisabled('?norender')).toBe(true)
    expect(renderDisabled('?bots=3&norender=1')).toBe(true)
  })
  it('stays off for explicit 0 / false', () => {
    expect(renderDisabled('?norender=0')).toBe(false)
    expect(renderDisabled('?norender=false')).toBe(false)
  })
  it('treats garbage values as on (any value except 0/false)', () => {
    expect(renderDisabled('?norender=yes')).toBe(true)
    expect(renderDisabled('?norender=')).toBe(true)
  })
  it('repeated params: the first one wins', () => {
    expect(renderDisabled('?norender=0&norender=1')).toBe(false)
    expect(renderDisabled('?norender=1&norender=0')).toBe(true)
  })
})
