import { afterEach, describe, expect, it } from 'vitest'
import { hitboxSwitches } from '../src/damage'
import { duelEnv, replayCell } from './support/diffloop'
import { parseIn } from './support/duel'

// flinch-gates cells (PR #861 fixtures): the two ShouldDoLargeFlinch gates, source-read [R] at the reference TakeDamage/impulse branch.
// cv-awp-s1: victim holds IN_DUCK from row 0, fully ducked at the hit; rig MEASURED hg=1 head, no knockback, small-flinch branch.
// mv-awp-s1: victim walks away from row 100 and jumps at rows 167-169; at hit 1 the 3D speed is 344.02 (> 300), rig MEASURED no
// impulse: vx keeps -250, vz keeps falling by 8 per tick. Only hit 1 of each cell is a pin (mv hit 2 is unexplained on the rig, per the
// cell README), so the mv compare stops 16 rows after the health drop.
const D = 'duel/flinch-gates/'
const TOL = 0.0005
const NAMES = ['ox', 'oy', 'oz', 'vx', 'vy', 'vz', 'health']
function env() {
  return {
    ...duelEnv(),
    DUZ_GIVE1: 'weapon_awp',
    DUZ_GIVE2: 'weapon_usp',
    DUZ_POS1: '-2129.99,-987.99,-27.9688',
    DUZ_HP2: '9999',
    DUZ_ARMOR2: '0',
  }
}
function victimDiff(stem: string, in2: number[][], rows?: number) {
  const c = replayCell('flinch-gates', D, stem, 10, env(), in2)
  const rig = c.rig[1].rows
  const sim = c.sim.out[1].rows
  const idx = NAMES.map((n) => c.rig[1].header.indexOf(n))
  const n = Math.min(rows ?? Infinity, rig.length, sim.length)
  let worst = 0
  let first = ''
  for (let r = 0; r < n; r++)
    idx.forEach((ci, k) => {
      const d = Math.abs(
        ((rig[r] as number[])[ci] as number) - ((sim[r] as number[])[ci] as number),
      )
      if (d > worst) worst = d
      if (d > 0.1 && !first)
        first = `row ${r} ${NAMES[k]} rig ${(rig[r] as number[])[ci]} sim ${(sim[r] as number[])[ci]}`
    })
  const hi = c.rig[1].header.indexOf('health')
  const hitRow = rig.findIndex(
    (r, i) => i > 0 && ((r as number[])[hi] as number) < ((rig[i - 1] as number[])[hi] as number),
  )
  return { n, worst, first, hitRow, rl: rig.length, sl: sim.length }
}
describe('large-flinch gates', () => {
  // STILL OPEN, updated classification CONDITION MISMATCH (dump-vs-live pose delta): ducked onehanded victims now trace against the
  // dumped crouch pose (hitbox-bones-crouch.ts, #871; no fitted scale) instead of the z-stretched standing boxes, and the sim now HITS
  // where it missed before. But the group is wrong: sim arm (bone 9, dmg 114) where the rig's live trace hit the head (DUZHITF hg=1 at
  // dist 192.70927, dmg 456). A raw python trace of the dump's own world boxes (DUZHBM x DUZHBDEF) with the rig's logged DUZFB dir
  // reproduces the sim exactly (arm bone 9 at 193.591, head bone 7 at 194.093; with the 1.0 sv_clienttrace expansion: arm 192.187,
  // head 192.801), so the sim and the dump agree and it is the dump's settled pose that sits ~1.4 u behind the live victim's head box
  // front at the hit (cv DUZPOSE: seq 16 frame 179.1484 blend0 53 blend1 127 gaityaw 127.44 gaitseq 2; the dump prints no blend/gait
  // state for its rows - OPEN question for path 2). The duck FLINCH gate is still NOT replay-verified end to end. Ledger row stays open.
  // GREEN since the VERIFIED per-face expansion rule landed (judge 2026-12-07): the uniform-inflate
  // placeholder was the whole arm-first divergence; with the per-face margins the dumped crouch pose +
  // the logged DUZFB ray resolves hg1 head at the right tick and the cell replays clean. Ledger: the
  // flipped green gets a row via parity (disclosed, not a quiet re-pin).
  it('cv-awp-s1-r1: ducked victim, no knockback, full cell', () => {
    const duck = parseIn(Array.from({ length: 900 }, () => '0,0,0,4,0,180,10,0,-1').join('\n'))
    const r = victimDiff('cv-awp-s1-r1', duck)
    expect(r.sl).toBe(r.rl)
    expect(r.hitRow).toBeGreaterThan(0)
    expect(r.first).toBe('')
    expect(r.worst).toBeLessThan(TOL)
  })
  it('mutant check: the retired z-stretch approximation still misses the ducked victim entirely', () => {
    hitboxSwitches.standingWhenDucked = true
    const duck = parseIn(Array.from({ length: 900 }, () => '0,0,0,4,0,180,10,0,-1').join('\n'))
    const stretched = victimDiff('cv-awp-s1-r1', duck)
    hitboxSwitches.standingWhenDucked = false
    const dumped = victimDiff('cv-awp-s1-r1', duck)
    // The old approximation misses entirely (health never drops); the dumped pose with the VERIFIED
    // expansion replays the cell clean (no diff). The arm-first middle state died with the placeholder.
    expect(stretched.first).toContain('health rig 9543 sim 9999')
    expect(dumped.first).toBe('')
  })
  afterEach(() => {
    hitboxSwitches.standingWhenDucked = false
  })
  it('mv-awp-s1-r1: victim at 344 u/s 3D, no impulse, through hit 1 + 16 rows', () => {
    // gen-vmove.py WALK=100 JUMP=167: fwd 400 from row 100, IN_JUMP (button 2) held rows 167-169.
    const move = parseIn(
      Array.from(
        { length: 900 },
        (_, r) => `${r >= 100 ? 400 : 0},0,0,${r >= 167 && r < 170 ? 2 : 0},0,180,10,0,-1`,
      ).join('\n'),
    )
    const probe = victimDiff('mv-awp-s1-r1', move, 250)
    expect(probe.hitRow).toBeGreaterThan(0)
    const r = victimDiff('mv-awp-s1-r1', move, probe.hitRow + 17)
    expect(r.first).toBe('')
    expect(r.worst).toBeLessThan(TOL)
    // Rows past the pin window are excluded: the rig's hit 2 is unexplained (per the cell README), not a sim divergence.
  })
})
