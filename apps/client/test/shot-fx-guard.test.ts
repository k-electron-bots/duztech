import { describe, expect, it } from 'vitest'
import { FirePredictor } from '../src/shot-fx'

// WEAPON_NOCLIP weapons report ammo -1 (source m_iClip; oracle session fixture f1089). The pending
// clamp in FirePredictor.predict must floor at 0: without it an empty pending list takes length -1
// and throws. The public flow never reaches that state (a weapon switch clears pending first), so
// the guard is pinned by driving the predictor's internals directly - the mutant dies here.
describe('FirePredictor no-clip ammo guard', () => {
  it('a knife snapshot with ammo -1 clamps pending to 0 instead of a negative length', () => {
    const p = new FirePredictor()
    const internals = p as unknown as { pending: number[]; weaponId: string }
    internals.pending = [1, 2]
    internals.weaponId = 'knife'
    expect(() =>
      p.predict(10, false, false, {
        alive: true,
        weapon: 'knife',
        ammo: -1,
        reloading: false,
        silenced: false,
        burst: false,
      }),
    ).not.toThrow()
    expect(internals.pending).toEqual([])
  })
})
