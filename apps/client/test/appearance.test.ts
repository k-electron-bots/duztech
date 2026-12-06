import { describe, expect, it } from 'vitest'
import { LOOKS, lookFor } from '../src/appearance'

describe('appearance palettes (menu retired; client.cpp:1656 model order kept)', () => {
  it('has four looks per team, the source model order', () => {
    expect(LOOKS.T.map((l) => l.model)).toEqual(['terror', 'leet', 'arctic', 'guerilla'])
    expect(LOOKS.CT.map((l) => l.model)).toEqual(['urban', 'gsg9', 'sas', 'gign'])
  })
  it('falls back to slot 1 when no appearance is chosen yet', () => {
    expect(lookFor('T', 0).model).toBe('terror')
    expect(lookFor('CT', undefined).model).toBe('urban')
    expect(lookFor('CT', 3).model).toBe('sas')
    expect(lookFor('T', 9).model).toBe('terror')
  })
})
