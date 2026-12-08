import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import type { Vec3 } from '../src/vec'

// Row 1.223 step 1 (drowning timing pin). Three sources disagree on the drowning cadence unit:
//  - SOURCE (the reference source tree master, dlls/player.cpp:3207-3257, player.h:84): air_finished =
//    time + AIRTIME (12 s) while waterlevel != 3 (:3214); at waterlevel 3 the damage fires once
//    time > air_finished and time > pain_finished (:3239-3240), then pain_finished = time + 1 (:3260),
//    dmg ramps 2 -> 3 -> 4 -> 5 (:3243-3246). So first tick ~12 s after submersion and ~1 s between ticks.
//  - RIG (row 1.12): 1168 frames first tick, 97/98 frames between ticks. 1168/12 s = 97.3 frames per
//    game second, the same ratio as 97.3 frames per 1 s gap: the rig frame was ~10.28 ms in those
//    captures, so "frames" there are 12.0 s and 1.0 s of game time, not 10 ms ticks.
//  - ORACLE (fixtures/oracle/round-length/run-1..3.txt, DUZDMG type=16384 DMG_DROWN game-time t):
//    every gap between consecutive drown hits of a victim is 1.00 or 1.01 s (1384 gaps), mean 1.0049.
// The sim steps 10 ms per tick (TICK_RATE 100), so 97/98 ticks is 0.97-0.98 s, 2.5-3% faster than both
// the source and the oracle. The unit conversion of the rig frame count into sim ticks was wrong.
const FIX = new URL('./fixtures/oracle/round-length/', import.meta.url)

const oracleGaps = (): number[] => {
  const gaps: number[] = []
  for (const run of [1, 2, 3]) {
    const last = new Map<number, number>()
    for (const line of readFileSync(new URL(`run-${run}.txt`, FIX), 'utf8').split('\n')) {
      if (!line.startsWith('DUZDMG ') || !line.includes('type=16384')) continue
      const t = Number(/ t=([\d.]+)/.exec(line)?.[1])
      const v = Number(/victim=(\d+)/.exec(line)?.[1])
      const prev = last.get(v)
      if (prev !== undefined && t - prev < 2.5) gaps.push(t - prev)
      last.set(v, t)
    }
  }
  return gaps
}

const map = loadArena()
const WET: Vec3 = [-1800, -600, -250]
const dive = () => {
  const g = new Game(map, 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.step()
  return { g, b }
}
const hold = (g: Game, p: Player) => {
  p.move.pos = [...WET]
  p.move.vel = [0, 0, 0]
  return g.step()
}
/** Ticks (10 ms each) at which the submerged player takes its first n drown hits, counted from the first wet tick. */
const hitTicks = (n: number): number[] => {
  const { g, b } = dive()
  const at: number[] = []
  let i = 0
  while (at.length < n && b.alive) {
    i++
    if (hold(g, b).some((e) => e.t === 'drown')) at.push(i)
  }
  return at
}

describe('row 1.223 drowning cadence vs source and oracle', () => {
  it('oracle fixture: all 1384 drown gaps are 1.00 or 1.01 s, mean about 1.005 s', () => {
    const gaps = oracleGaps()
    expect(gaps.length).toBeGreaterThan(1300)
    for (const gap of gaps) expect([1.0, 1.01]).toContain(Math.round(gap * 100) / 100)
    const mean = gaps.reduce((a, c) => a + c, 0) / gaps.length
    expect(mean).toBeGreaterThan(1.004)
    expect(mean).toBeLessThan(1.006)
  })

  it('sim gap between drown hits is exactly 101 ticks (1 s, source strict > pain_finished = time + 1)', () => {
    const at = hitTicks(8)
    const gaps = at.slice(1).map((t, i) => t - (at[i] as number))
    // Exact pin: the source's strict compare at exact 10 ms ticks gives 101 (mutation 101 -> 100 is red).
    for (const gap of gaps) expect(gap).toBe(101)
    const mean = gaps.reduce((a, c) => a + c, 0) / gaps.length
    expect(mean / 100).toBeGreaterThan(1.0)
    expect(mean / 100).toBeLessThan(1.0105)
  })

  it('sim first drown hit lands 12 s after the last non-submerged tick, source AIRTIME 12', () => {
    // air_finished = t0 + 12 s on the last tick before waterlevel 3; the first tick with time > air_finished is
    // 1201 ticks after t0, i.e. the 1201st tick counted from t0 = the 1201st wet tick here (the first wet tick is t0 + 1).
    const [first] = hitTicks(1)
    expect(first).toBe(1201) // mutation 1200 or 1168 is red
  })
})
