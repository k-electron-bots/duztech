import { describe, expect, it } from 'vitest'
import { modePrint } from '../src/mode-print'

describe('fire-mode center print (detector net: the toggle action must say what it did)', () => {
  const g = (weapon: string, burst: boolean) => ({ weapon, burst })
  it('glock18: burst on prints, semi back prints', () => {
    expect(modePrint(g('glock18', false), g('glock18', true))).toBe('Switched to Burst-Fire mode')
    expect(modePrint(g('glock18', true), g('glock18', false))).toBe('Switched to semi-automatic')
  })
  it('no print on a spawn, a weapon change, or a steady state', () => {
    expect(modePrint(undefined, g('glock18', true))).toBeNull()
    expect(modePrint(g('usp', false), g('glock18', true))).toBeNull()
    expect(modePrint(g('glock18', true), g('glock18', true))).toBeNull()
    expect(modePrint(g('glock18', false), g('glock18', false))).toBeNull()
  })
  it('an absent burst flag reads as semi (FireState.burst is optional)', () => {
    expect(modePrint({ weapon: 'glock18' }, { weapon: 'glock18' })).toBeNull()
    expect(modePrint({ weapon: 'glock18' }, g('glock18', true))).toBe('Switched to Burst-Fire mode')
  })
})
