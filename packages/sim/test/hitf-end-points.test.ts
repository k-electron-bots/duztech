import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { duelEnv, replayCell } from './support/diffloop'

// Every rig hit (DUZHITF, shooter and victim hits, all committed h10/h40/h50 cells, MEASURED) against the sim's hit on the same shot:
// end point within 0.05 u and the same hit group (judge bar, Dec 7). Rig hit group numbers: 1 head, 2 chest, 3 stomach, 4/5 arms, 6/7 legs.
const D = 'duel/p1-glock-v2/'
const GROUP: Record<number, string> = {
  1: 'head',
  2: 'chest',
  3: 'stomach',
  4: 'arms',
  5: 'arms',
  6: 'legs',
  7: 'legs',
}
const CELLS: [string, number][] = [
  ['h10-s0-r1', 10],
  ['h10-s1-r1', 10],
  ['h10-s12345-r1', 10],
  ['h40-s0-r1', 40],
  ['h40-s1-r1', 40],
  ['h40-s12345-r1', 40],
  ['h50-s0-r1', 50],
]
/** Rig hit t=212.44 of every h40 cell has no sim counterpart: the sim's first shot of that burst fires one 40 ms row later (weapon timing at 40 ms, OPEN, secondary). Not a ray error. */
const KNOWN_OPEN_H40 = 212.44

for (const [stem, ms] of CELLS) {
  describe(`rig hit end points, ${stem}`, () => {
    const cell = replayCell('p1-glock-v2', D, stem, ms, duelEnv())
    const text = readFileSync(
      new URL(`./fixtures/oracle/${D}${stem}.events.txt`, import.meta.url),
      'utf8',
    )
    const rig = text
      .split('\n')
      .filter((l) => l.startsWith('DUZHITF'))
      .map((l) => ({
        t: Number(/ t=(\S+)/.exec(l)?.[1]),
        hg: Number(/ hg=(\d+)/.exec(l)?.[1]),
        end: (/ end=(\S+)/.exec(l)?.[1] ?? '').split(',').map(Number),
      }))
    it('every rig hit has a sim hit within 0.05 u with the same group', () => {
      expect(cell.sim.hits.length).toBe(rig.length)
      const bad: string[] = []
      for (const r of rig) {
        const near = cell.sim.hits
          .map((h) => ({
            h,
            d: Math.hypot(
              h.end[0] - (r.end[0] as number),
              h.end[1] - (r.end[1] as number),
              h.end[2] - (r.end[2] as number),
            ),
          }))
          .sort((a, b) => a.d - b.d)[0]
        const ok = near && near.d < 0.05 && near.h.group === GROUP[r.hg]
        if (!ok && !(ms === 40 && r.t === KNOWN_OPEN_H40))
          bad.push(`t=${r.t} hg=${r.hg} nearest ${near?.d}`)
      }
      expect(bad).toEqual([])
    })
    if (ms === 40)
      it('the t=212.44 shot stays the one known open row (fails when the 40 ms timing is fixed)', () => {
        const r = rig.find((x) => x.t === KNOWN_OPEN_H40) as (typeof rig)[number]
        const d = Math.min(
          ...cell.sim.hits.map((h) =>
            Math.hypot(
              h.end[0] - (r.end[0] as number),
              h.end[1] - (r.end[1] as number),
              h.end[2] - (r.end[2] as number),
            ),
          ),
        )
        expect(d).toBeGreaterThan(0.05)
      })
  })
}
