import { describe, expect, it } from 'vitest'
import { appearanceKey, LOOKS, lookFor } from '../src/appearance'

describe('appearance menu (client.cpp:1656)', () => {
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
  it('keys 1..4 pick, key 5 is Auto-select, others are ignored', () => {
    expect(appearanceKey('Digit2')).toBe(2)
    expect(appearanceKey('Numpad4')).toBe(4)
    expect(appearanceKey('Digit5')).toBe(0)
    expect(appearanceKey('Digit6')).toBeNull()
    expect(appearanceKey('KeyM')).toBeNull()
  })
})
