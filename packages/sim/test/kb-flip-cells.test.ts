import { afterEach, describe, expect, it } from 'vitest'
import { kickSwitches } from '../src/gun'
import { duelEnv, replayCell } from './support/diffloop'

// kb-flip cells (PR #856 fixtures, rig cs.so 578de5a4, DUZ_KBZERO forced zero draws): m4a1 KickBack direction flips. A priori cells chosen
// before capture: zero at shot 2 (kb-z1), zero at shot 5 (kb-z4), zeros at shots 1 and 2 back to back (kb-z01), and a 27-shot burst with
// natural draws including zeros at k=7 and k=11 (kb-burst). The sim consumes the logged DUZKB draws by index (diffloop kickBackDraws), so
// the flip path and the punch clamps are exercised exactly. r1 vs r2 were MEASURED identical on the rig; r1 is replayed here.
// Together with the no-flip cells in large-flinch-cells.test.ts this closes the flip-path gap on ledger row 1.318 (parity owns the row).
const D = 'duel/kb-flip/'
const CELLS: [string, number][] = [
  ['kb-z1-r1', 4],
  ['kb-z4-r1', 7],
  ['kb-z01-r1', 4],
  ['kb-burst-r1', 27],
]
function shooterDiff(stem: string) {
  const env = {
    ...duelEnv(),
    DUZ_GIVE1: 'weapon_m4a1',
    DUZ_GIVE2: 'weapon_usp',
    DUZ_POS1: '-2129.99,-987.99,-27.9688',
    DUZ_HP2: '9999',
    DUZ_ARMOR2: '0',
  }
  const c = replayCell('kb-flip', D, stem, 10, env)
  const h = c.rig[0].header
  const col = (name: string) => h.indexOf(name)
  const n = Math.min(c.rig[0].rows.length, c.sim.out[0].rows.length)
  const bad: string[] = []
  for (const name of ['punchx', 'punchy']) {
    const ci = col(name)
    for (let r = 0; r < n; r++)
      if (
        Math.abs(
          ((c.rig[0].rows[r] as number[])[ci] as number) -
            ((c.sim.out[0].rows[r] as number[])[ci] as number),
        ) > 0.001
      )
        bad.push(`${name} row ${r}`)
  }
  const py = col('punchy')
  const px = col('punchx')
  const simPunchY = c.sim.out[0].rows.map((r) => (r as number[])[py] as number)
  const simPunchX = c.sim.out[0].rows.map((r) => (r as number[])[px] as number)
  return {
    bad,
    n,
    rl: c.rig[0].rows.length,
    sl: c.sim.out[0].rows.length,
    simPunchY,
    simPunchX,
    consumed: c.sim.kickBackConsumed,
  }
}
afterEach(() => {
  kickSwitches.noFlip = false
})
describe('kb-flip cells: shooter punch, sign included, flip path', () => {
  for (const [stem, shots] of CELLS)
    it(stem, () => {
      const r = shooterDiff(stem)
      expect(r.sl).toBe(r.rl)
      expect(r.bad).toEqual([])
      expect(r.consumed).toBe(shots)
      // The flip happened: the lateral punch goes positive at some point (the no-flip cells never do).
      expect(Math.max(...r.simPunchY)).toBeGreaterThan(0)
    })
  it('kb-z4 and kb-burst reach the up clamp at -3.5 and the burst reaches the lateral clamp', () => {
    expect(Math.min(...shooterDiff('kb-z4-r1').simPunchX)).toBeCloseTo(-3.5, 4)
    const b = shooterDiff('kb-burst-r1')
    expect(Math.min(...b.simPunchX)).toBeCloseTo(-3.5, 4)
    expect(Math.min(...b.simPunchY)).toBeCloseTo(-2.25, 4)
  })
  it('mutant: noFlip leaves the burst on the negative side and diverges', () => {
    kickSwitches.noFlip = true
    const r = shooterDiff('kb-z1-r1')
    expect(Math.max(...r.simPunchY)).toBeLessThanOrEqual(0)
    expect(r.bad.length).toBeGreaterThan(0)
  })
})
