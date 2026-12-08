import { afterEach, describe, expect, it } from 'vitest'
import { flinchSwitches } from '../src/game'
import { moveSwitches } from '../src/movement'
import { duelEnv, replayCell } from './support/diffloop'

const D = 'duel/flinch-large/'
function victimDiff(stem: string, sx: string, w: string) {
  const env = {
    ...duelEnv(),
    DUZ_GIVE1: `weapon_${w}`,
    DUZ_GIVE2: 'weapon_usp',
    DUZ_POS1: `${sx},-987.99,-27.9688`,
    DUZ_HP2: '9999',
    DUZ_ARMOR2: '0',
  }
  const c = replayCell('flinch-large', D, stem, 10, env)
  const rig = c.rig[1].rows
  const sim = c.sim.out[1].rows
  const names = ['ox', 'oy', 'oz', 'vx', 'vy', 'vz', 'health']
  const idx = names.map((n) => c.rig[1].header.indexOf(n))
  const n = Math.min(rig.length, sim.length)
  let worst = 0
  let first = ''
  for (let r = 0; r < n; r++)
    idx.forEach((ci, k) => {
      const d = Math.abs(
        ((rig[r] as number[])[ci] as number) - ((sim[r] as number[])[ci] as number),
      )
      if (d > worst) worst = d
      if (d > 0.1 && !first)
        first = `row ${r} ${names[k]} rig ${(rig[r] as number[])[ci]} sim ${(sim[r] as number[])[ci]}`
    })
  return { n, rl: rig.length, sl: sim.length, worst, first }
}
const TOL = 0.0005 // the rig CSV carries 4 decimals
afterEach(() => {
  flinchSwitches.knockback = 170
  flinchSwitches.velMod = 0.65
  moveSwitches.noVelMod = false
  moveSwitches.noFrictionDrop = false
})
// Full-cell replay of the awp cells (PR #849, rig MEASURED, r1=r2, 3 seeds): victim origin, velocity and health on every row (about 557 rows each).
// The mechanism was derived from the source ([R] player.cpp 1245-1250, 4777-4786, PM_Friction) and the 8 tick speeds were known before that
// derivation: post-hoc agreement, not blind. The blind cell is lf-awp-duck400-s1 (attacker crouched, 400 u): the sim was run on its stream
// before its numbers were read in the cell file, but the PR message carrying them had already been relayed, so it is a check, not a clean prediction.
describe('awp large flinch, full cell replay, victim rows', () => {
  for (const [stem, sx] of [
    ['lf-awp-s1-r1', '-2129.99'],
    ['lf-awp-s0-r1', '-2129.99'],
    ['lf-awp-s12345-r1', '-2129.99'],
    ['lf-awp-duck400-s1-r1', '-2329.99'],
  ] as const)
    it(stem, () => {
      const r = victimDiff(stem, sx, 'awp')
      expect(r.sl).toBe(r.rl)
      expect(r.first).toBe('')
      expect(r.worst).toBeLessThan(TOL)
    })
})
describe('mutants fail on lf-awp-s1-r1', () => {
  const bad = () => victimDiff('lf-awp-s1-r1', '-2129.99', 'awp').worst
  it('wrong knockback 150', () => {
    flinchSwitches.knockback = 150
    expect(bad()).toBeGreaterThan(1)
  })
  it('wrong modifier 0.5', () => {
    flinchSwitches.velMod = 0.5
    expect(bad()).toBeGreaterThan(1)
  })
  it('no PreThink modifier', () => {
    moveSwitches.noVelMod = true
    expect(bad()).toBeGreaterThan(1)
  })
  it('no friction drop', () => {
    moveSwitches.noFrictionDrop = true
    expect(bad()).toBeGreaterThan(1)
  })
})

// m4a1 cells (PR #849, rig build 40fabb07, DUZKB draws 3,5,6,1 in every cell): the sim does not yet consume the logged draws. All draws in #849 are on
// the no-flip path (the flip fires only on draw 0), so these rows do not exercise the direction flip or the lateral clamp: m4a1 recoil parity is NOT
// closed (row 1.318 OPEN, flip path UNVERIFIED). Victim rows replayed with the stacked large-flinch impulses.
describe('m4a1 large flinch, victim rows (no-flip path only)', () => {
  for (const s of ['s1', 's0'])
    it(`lf-m4a1-${s}-r1`, () => {
      const r = victimDiff(`lf-m4a1-${s}-r1`, '-2129.99', 'm4a1')
      expect(r.sl).toBe(r.rl)
      expect(r.first).toBe('')
      expect(r.worst).toBeLessThan(TOL)
    })
  // OPEN divergence, not yet classified: seed 12345 differs from row 78 (rig ox -1924.4692, sim -1923.3919)
  it.fails('lf-m4a1-s12345-r1 (OPEN, unclassified)', () => {
    expect(victimDiff('lf-m4a1-s12345-r1', '-2129.99', 'm4a1').first).toBe('')
  })
})
