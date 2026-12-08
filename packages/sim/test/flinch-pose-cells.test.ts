import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { duelEnv, replayCell } from './support/diffloop'

// Head and chest flinch bursts (PR #827 oracle/duel/flinch-pose, rig MEASURED): glock burst at 200 u, alternating head and chest aim. After a head or
// chest hit the victim plays head_flinch (seq 100): shots 2 and 3 of a head cycle miss (the head box moves), chest cycles hit hg2 on all three.
// Every rig hit must have a sim hit within 0.05 u with the same group, and the sim must have no extra hits.
const D = 'duel/flinch-pose/'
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
  ['fl-s1-a0', 0],
  ['fl-s1-a100', 100],
  ['fl-s0-a0', 0],
  ['fl-s0-a100', 100],
  ['fl-s12345-a0', 0],
  ['fl-s12345-a100', 100],
]
const dist = (a: number[], b: number[]) =>
  Math.hypot(
    (a[0] as number) - (b[0] as number),
    (a[1] as number) - (b[1] as number),
    (a[2] as number) - (b[2] as number),
  )

for (const [stem, armor] of CELLS) {
  describe(`head/chest flinch burst, ${stem}`, () => {
    const env = {
      ...duelEnv(),
      DUZ_GIVE2: 'weapon_usp',
      DUZ_POS1: '-2129.99,-987.99,-27.9688',
      DUZ_HP2: '9999',
      DUZ_ARMOR2: String(armor),
    }
    const cell = replayCell('flinch-pose', D, stem, 10, env)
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
    it('same number of hits as the rig (misses under the flinch pose included)', () => {
      expect(cell.sim.hits.length).toBe(rig.length)
    })
    it('every rig hit: sim end within 0.05 u, same hit group', () => {
      const bad: string[] = []
      for (const r of rig) {
        const near = cell.sim.hits
          .map((h) => ({ h, d: dist(h.end, r.end) }))
          .sort((a, b) => a.d - b.d)[0]
        if (!(near && near.d < 0.05 && near.h.group === GROUP[r.hg]))
          bad.push(`t=${r.t} hg=${r.hg} nearest ${near?.d?.toFixed(3)} ${near?.h.group}`)
      }
      expect(bad).toEqual([])
    })
  })
}
