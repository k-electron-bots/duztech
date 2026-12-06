import { describe, expect, it } from 'vitest'
import { loadAutoSwitch, loadFastSwitch, saveAutoSwitch, saveFastSwitch } from '../src/weaponselect'

const mem = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init))
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  }
}

// _cl_autowepswitch default 1 (player.cpp:9404-9409). hud_fastswitch is 0 in stock (cs16-client ammo.cpp:281); Karim-approved deviation 12-05: default ON, an explicit OFF stays honored.
describe('weapon switching preferences', () => {
  it('defaults: autoswitch on, fast switch ON (Karim product call)', () => {
    expect(loadAutoSwitch(mem())).toBe(1)
    expect(loadFastSwitch(mem())).toBe(true)
  })
  it('an explicit OFF is honored', () => {
    const s = mem()
    saveFastSwitch(false, s)
    expect(s.getItem('duzFastSwitch')).toBe('0')
    expect(loadFastSwitch(s)).toBe(false)
  })
  it('round trip through storage', () => {
    const s = mem()
    saveAutoSwitch(0, s)
    saveFastSwitch(true, s)
    expect(s.getItem('duzAutoSwitch')).toBe('0')
    expect(s.getItem('duzFastSwitch')).toBe('1')
    expect(loadAutoSwitch(s)).toBe(0)
    expect(loadFastSwitch(s)).toBe(true)
  })
  it('garbage falls back to the defaults', () => {
    const s = mem({ duzAutoSwitch: 'x', duzFastSwitch: '7' })
    expect(loadAutoSwitch(s)).toBe(1)
    expect(loadFastSwitch(s)).toBe(true)
  })
})
