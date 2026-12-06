// Spawn rotation vs the oracle (docs/roundtime-spawns-oracle.md, fixtures/oracle/round-timing/spawn-order.trace.txt).
// 12 forced restarts, one T and one CT. Oracle T origins = sim T spawn entries 1..12 consecutively, CT = entries 0..11
// consecutively (x, y compared; the spawn height difference is a separate open item and is not pinned here).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'

const trace = readFileSync(
  new URL('./fixtures/oracle/round-timing/spawn-order.trace.txt', import.meta.url),
  'utf8',
)
const oracle = trace
  .split('\n')
  .filter((l) => l.startsWith('DUZRND') && l.includes('ori1='))
  .map((l) => {
    const xy = (k: string) => {
      const m = new RegExp(`${k}=(-?[\\d.]+),(-?[\\d.]+),`).exec(l)
      return [Number(m?.[1]), Number(m?.[2])]
    }
    return { t: xy('ori1'), ct: xy('ori2') }
  })

describe('spawn rotation vs oracle', () => {
  it('the oracle trace has 12 restarts', () => expect(oracle).toHaveLength(12))
  // Offset: the oracle T joined first and consumed spawn entry 0 before the first restart, so T compares to sim
  // rounds 1..12 and CT to rounds 0..11. The consecutive walk is what is pinned.
  it('T walks sim entries 1..12 and CT entries 0..11, consecutively', () => {
    const g = new Game(loadArena(), 7)
    g.awaitingStart = false
    const t = g.addPlayer(1, 't', 'T')
    const c = g.addPlayer(2, 'c', 'CT')
    const sim: { t: number[]; ct: number[] }[] = []
    for (let i = 0; i < 13; i++) {
      g.startRound()
      sim.push({ t: [t.move.pos[0], t.move.pos[1]], ct: [c.move.pos[0], c.move.pos[1]] })
    }
    expect(oracle.map((o) => o.t)).toEqual(sim.slice(1, 13).map((s) => s.t))
    expect(oracle.map((o) => o.ct)).toEqual(sim.slice(0, 12).map((s) => s.ct))
  })
})
