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
  flinchSwitches.feetOrigin = false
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
  it('feet instead of the hull-centre origin fails on the blind cell', () => {
    flinchSwitches.feetOrigin = true
    expect(victimDiff('lf-awp-duck400-s1-r1', '-2329.99', 'awp').worst).toBeGreaterThan(0.05)
  })
  it('no friction drop', () => {
    moveSwitches.noFrictionDrop = true
    expect(bad()).toBeGreaterThan(1)
  })
})

// m4a1 cells (PR #849, rig build 40fabb07, DUZKB draws 3,5,6,1 in every cell): the sim consumes the logged DUZKB draws (diffloop, kickBackDraws). All draws in #849 are on
// the no-flip path (the flip fires only on draw 0), so these rows do not exercise the direction flip or the lateral clamp: m4a1 recoil parity is NOT
// closed (row 1.318 OPEN, flip path UNVERIFIED). Victim rows replayed with the stacked large-flinch impulses.
describe('m4a1 large flinch, victim rows (no-flip path only)', () => {
  for (const s of ['s1', 's0', 's12345'])
    it(`lf-m4a1-${s}-r1`, () => {
      const r = victimDiff(`lf-m4a1-${s}-r1`, '-2129.99', 'm4a1')
      expect(r.sl).toBe(r.rl)
      expect(r.first).toBe('')
      expect(r.worst).toBeLessThan(TOL)
    })
})

// Shooter rows: punchx and punchy on every row, signs included (the sim kick direction was opposite to the rig's before this fix: the first lateral
// kick of an m4a1 burst is negative on the rig, m_iDirection starts at 0, weapons.cpp 760-763 and the stock-binary branch 791-804). The older
// m4a1-harness test compares |punchy| only, which hid the sign.
describe('m4a1 shooter rows, sign included', () => {
  for (const s of ['s1', 's0', 's12345'])
    it(`lf-m4a1-${s}-r1`, () => {
      const env = {
        ...duelEnv(),
        DUZ_GIVE1: 'weapon_m4a1',
        DUZ_GIVE2: 'weapon_usp',
        DUZ_POS1: '-2129.99,-987.99,-27.9688',
        DUZ_HP2: '9999',
        DUZ_ARMOR2: '0',
      }
      const c = replayCell('flinch-large', D, `lf-m4a1-${s}-r1`, 10, env)
      const h = c.rig[0].header
      const badRows = (name: string): number[] => {
        const ci = h.indexOf(name)
        const out: number[] = []
        for (let r = 0; r < Math.min(c.rig[0].rows.length, c.sim.out[0].rows.length); r++)
          if (
            Math.abs(
              ((c.rig[0].rows[r] as number[])[ci] as number) -
                ((c.sim.out[0].rows[r] as number[])[ci] as number),
            ) > 0.001
          )
            out.push(r)
        return out
      }
      expect(badRows('punchx')).toEqual([])
      expect(badRows('punchy')).toEqual([])
      expect(c.sim.kickBackConsumed).toBe(4)
      // OPEN (ledger row via parity): the post-burst shots-counter decay (and the accuracy it feeds) steps one
      // row EARLY in the sim at the four decay steps - sim 134/137/140/143, rig 135/138/141/144 (the older comment
      // here said "late"; the probe shows the sim steps first). Cause READ (weapons.cpp:1143-1156): the source
      // decrements when float32(time+0.4f) < accumulated float32 time, so the boundary frame depends on the
      // capture's real-time frame grid - this capture's grid is exactly 0.0100 s and the rig steps at edge+40,
      // while the older akfire capture (grid ~0.0102 s, release at t=20.6034) steps at edge+39 and the sim's +39
      // anchor keeps its harness green. One integer anchor cannot match both captures: CONDITION MISMATCH
      // (capture grid jitter), judge question. Pinned exactly so a ruling shows.
      expect(badRows('shots')).toEqual([134, 137, 140, 143])
      expect(badRows('acc')).toEqual([143])
    })
})
