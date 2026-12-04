import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SENSITIVITY,
  loadSensitivity,
  MAX_SENSITIVITY,
  MIN_SENSITIVITY,
  parseSensitivity,
  saveSensitivity,
  SENSITIVITY_STORAGE_KEY,
} from '../src/sensitivity'

function memStore(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init))
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  }
}

// Row 1.176: the player sensitivity setting (stock cvar default 3), persisted in localStorage.
describe('player sensitivity setting', () => {
  it('stock default is 3 and the storage key is duzSensitivity', () => {
    expect(DEFAULT_SENSITIVITY).toBe(3)
    expect(SENSITIVITY_STORAGE_KEY).toBe('duzSensitivity')
  })

  it('an empty store loads the default', () => {
    expect(loadSensitivity(memStore())).toBe(3)
  })

  it('save then load round-trips', () => {
    const s = memStore()
    saveSensitivity(4.5, s)
    expect(s.getItem('duzSensitivity')).toBe('4.5')
    expect(loadSensitivity(s)).toBe(4.5)
  })

  it('garbage, zero, negative and non-finite values fall back to the default', () => {
    for (const raw of ['abc', '', '0', '-2', 'NaN', 'Infinity', null]) {
      expect(parseSensitivity(raw)).toBe(3)
    }
  })

  it('values clamp to the allowed range', () => {
    expect(parseSensitivity('0.0001')).toBe(MIN_SENSITIVITY)
    expect(parseSensitivity('9999')).toBe(MAX_SENSITIVITY)
    expect(MIN_SENSITIVITY).toBe(0.1)
    expect(MAX_SENSITIVITY).toBe(20)
    expect(MIN_SENSITIVITY).toBeLessThan(DEFAULT_SENSITIVITY)
    expect(MAX_SENSITIVITY).toBeGreaterThan(DEFAULT_SENSITIVITY)
  })

  it('save clamps and a throwing store does not break the game', () => {
    const s = memStore()
    saveSensitivity(9999, s)
    expect(loadSensitivity(s)).toBe(MAX_SENSITIVITY)
    const bad = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(loadSensitivity(bad)).toBe(3)
    expect(() => saveSensitivity(2, bad)).not.toThrow()
  })
})
