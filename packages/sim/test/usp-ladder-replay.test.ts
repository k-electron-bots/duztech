import { describe, expect, it } from 'vitest'
import { computeDamage } from '../src/damage'
import { weapon } from '../src/weapons'

// Row 1.80 regression guard: the 8 rig DUZBULLET captures of the USP range ladder (#395,
// fixtures/oracle/usp-ladder.md). Each row is the engine's real traveled distance, the base damage
// it printed (34 unsilenced, 30 silenced = USP_DAMAGE_SIL) and the int damage after the range
// modifier. Model: int(base x 0.79^(traveled/500)), truncated at the range step, before the hit-group
// multiplier; traveled distance, not the setup distance.
// CAVEAT (measured 12-05): these 8 rows do NOT discriminate the divisor. Any divisor from 480 to 520 gives the same
// 8 truncated ints, so a /512 mutant passes this file. The divisor is anchored in the SOURCE, not in captures:
// reference dll FireBullets3 (dlls/cbase.cpp:1432) does iCurrentDamage *= Q_pow(flRangeModifier, flCurrentDistance / 500),
// with flCurrentDistance the accumulated traveled distance (which also matches the ladder's traveled basis). The
// captures here, the wall-chain row 1.106 and AWP 113@512 are consistent with /500 but do not discriminate it.
const LADDER: { traveled: number; base: number; want: number }[] = [
  { traveled: 54.41, base: 30, want: 29 },
  { traveled: 118.6, base: 30, want: 28 },
  { traveled: 182.61, base: 34, want: 31 },
  { traveled: 246.72, base: 34, want: 30 },
  { traveled: 310.84, base: 34, want: 29 },
  { traveled: 374.96, base: 34, want: 28 },
  { traveled: 439.0, base: 34, want: 27 },
  { traveled: 503.2, base: 30, want: 23 },
]

describe('USP range falloff ladder replay (#395 rig captures)', () => {
  const usp = weapon('usp')
  it.each(LADDER)('traveled $traveled u, base $base -> $want', ({ traveled, base, want }) => {
    const r = computeDamage(usp, 'chest', traveled, { armor: 0, helmet: false }, base)
    expect(r.health).toBe(want)
  })
  it('the weapon table carries both captured bases (34 unsilenced, 30 silenced) and range modifier 0.79', () => {
    expect(usp.damage).toBe(34)
    expect(usp.silencer?.damage).toBe(30)
    expect(usp.rangeMod).toBe(0.79)
  })
  it('truncation happens at the range step, before the hit-group multiplier (headshot at 40u: 33 x 4 = 132, not 133)', () => {
    const r = computeDamage(usp, 'head', 40, { armor: 0, helmet: false })
    expect(r.health).toBe(132)
  })
})
