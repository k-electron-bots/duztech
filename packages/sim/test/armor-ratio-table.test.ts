import { describe, expect, it } from 'vitest'
import { computeDamage } from '../src/damage'
import { weapon } from '../src/weapons'

// reference dll flRatio switch (base 0.5 x multiplier), relayed 2026-12-03 after builder
// re-measurement. RIG-CONFIRMED on the reference binary: deagle 0.75, aug 0.7, p90 0.75
// (P90_DAMAGE 21 confirmed with it), fiveseven 0.75, sg552 0.7, p228 0.625, mac10 0.475; previously rig-verified: usp 0.5
// (no switch case), m4a1 0.7, awp 0.975. All other values are [R] source-read until measured.
const TABLE: Record<string, { ratio: number; how: 'rig' | 'source' }> = {
  knife: { ratio: 0.85, how: 'source' }, // 1.7
  glock18: { ratio: 0.525, how: 'source' }, // 1.05 (the old rig 0.5 mark also fit the int-truncated pin)
  usp: { ratio: 0.5, how: 'rig' }, // no case
  p228: { ratio: 0.625, how: 'rig' }, // 1.25
  deagle: { ratio: 0.75, how: 'rig' }, // 1.5
  elites: { ratio: 0.525, how: 'source' }, // 1.05
  fiveseven: { ratio: 0.75, how: 'rig' }, // 1.5
  m3: { ratio: 0.5, how: 'source' }, // no case
  xm1014: { ratio: 0.5, how: 'source' }, // no case
  mac10: { ratio: 0.475, how: 'rig' }, // 0.95
  tmp: { ratio: 0.5, how: 'source' }, // no case
  mp5: { ratio: 0.5, how: 'source' }, // no case
  ump45: { ratio: 0.5, how: 'source' }, // no case
  p90: { ratio: 0.75, how: 'rig' }, // 1.5
  galil: { ratio: 0.775, how: 'source' }, // 1.55
  famas: { ratio: 0.7, how: 'source' }, // 1.4
  ak47: { ratio: 0.775, how: 'source' }, // 1.55
  m4a1: { ratio: 0.7, how: 'rig' }, // 1.4
  sg552: { ratio: 0.7, how: 'rig' }, // 1.4
  aug: { ratio: 0.7, how: 'rig' }, // 1.4
  scout: { ratio: 0.85, how: 'source' }, // 1.7
  awp: { ratio: 0.975, how: 'rig' }, // 1.95
  g3sg1: { ratio: 0.825, how: 'source' }, // 1.65
  sg550: { ratio: 0.725, how: 'source' }, // 1.45
  m249: { ratio: 0.75, how: 'source' }, // 1.5
}

describe('armor penetration table (reference dll flRatio switch, base 0.5 x multiplier)', () => {
  for (const [id, { ratio }] of Object.entries(TABLE)) {
    it(`${id}: ${ratio}`, () => {
      expect(weapon(id).armorRatio).toBeCloseTo(ratio, 9)
    })
  }
})

describe('armored headshot damage path (rig headshot method, row 1.35)', () => {
  it('deagle armored headshot at ~590u: health 126 (raw x 4 x 0.75, truncated)', () => {
    const r = computeDamage(weapon('deagle'), 'head', 590, { armor: 100, helmet: true })
    expect(r.health).toBe(126)
  })
})
