import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { areaAt, areasInReach, spotsInReach, type ReachArea } from '../src/botreload'
import { loadArena } from '../src/maps/arena'
import type { Vec3 } from '../src/vec'

// FindNearbyRetreatSpot collects hiding spots by SearchSurroundingAreas (nav_area.h:927-961, :964+): breadth-first from the
// bot's area, a neighbour joins when its closest point is within maxRange in 2D and the centre-to-centre chain distance is
// at most 1.5 x maxRange. Rig data: 93 calls of the reference game on this arena (retreat-checks.txt).
const map = loadArena()
const box = (
  id: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  conns: number[][] = [[], [], [], []],
): ReachArea => ({
  id,
  lo: [x0, y0, 0],
  hi: [x1, y1, 0],
  conns,
})

describe('areasInReach (synthetic gates)', () => {
  it('the start area is always visited, even beyond range', () => {
    const a = box(1, 5000, 5000, 5100, 5100)
    expect(areasInReach([a], a, [0, 0, 0], 100)).toEqual(new Set([1]))
  })
  it('2D overlap gate: a neighbour whose closest point is out of range is not added', () => {
    // 1 (0..100) -> 2 (150..1250): centre chain 625 is under 1.5 x 500, but 2 starts 150 from the bot at x 0... put the bot far.
    const a = box(1, 0, 0, 100, 100, [[], [2], [], []])
    const b = box(2, 700, 0, 800, 100)
    // bot at x 0: closest point of 2 is 700 away, range 500: out.
    expect(areasInReach([a, b], a, [0, 50, 0], 500)).toEqual(new Set([1]))
    expect(areasInReach([a, b], a, [300, 50, 0], 500)).toEqual(new Set([1, 2]))
  })
  it('chain gate: a 2D-close area behind a long chain is not added (1.5 x range)', () => {
    // 1 and 3 sit next to the bot; 2 is a far detour between them (chain 1 -> 2 -> 3 is long).
    const a = box(1, 0, 0, 100, 100, [[2], [], [], []])
    const b = box(2, 0, 1400, 100, 1500, [[3], [], [], []])
    const c = box(3, 120, 0, 220, 100)
    // range 1000: 2 is 1300+ from the bot in 2D -> not added by the overlap gate, so 3 is never reached either.
    expect(areasInReach([a, b, c], a, [50, 50, 0], 1000)).toEqual(new Set([1]))
    // a chain whose area passes the 2D gate but whose chain cost exceeds 1.5 x range:
    const d = box(1, 0, 0, 100, 100, [[], [2], [], []])
    const e = box(2, 1400, 0, 1500, 100, [[], [3], [], []])
    const f = box(3, 900, 0, 950, 100)
    // bot at x 1000: 2 is 400 away (in), chain cost centre 50 -> 1450 = 1400 (<= 1500) added; 3 is 0 away in 2D, chain 1400 + 525 = 1925 > 1500: out
    expect(areasInReach([d, e, f], d, [1000, 50, 0], 1000)).toEqual(new Set([1, 2]))
  })
})

describe('spotsInReach against the 93 oracle retreat calls', () => {
  const lines = readFileSync(
    new URL('./fixtures/oracle/nav-hiding-spots/retreat-checks.txt', import.meta.url),
    'utf8',
  ).split('\n')
  const calls: { pos: Vec3; area: number; range: number; cands: Vec3[] }[] = []
  for (const l of lines) {
    const m = l.match(/pos=(\S+),(\S+),(\S+) area=(\d+) range=(\d+) count=\d+ cand=(\S*)/)
    if (!m) continue
    calls.push({
      pos: [Number(m[1]), Number(m[2]), Number(m[3])],
      area: Number(m[4]),
      range: Number(m[5]),
      cands: (m[6] ?? '')
        .split(';')
        .filter((c) => c)
        .map((c) => c.split(',').map(Number) as Vec3),
    })
  }
  it('has the 93 calls', () => expect(calls.length).toBe(93))
  it('every candidate the reference kept (after its filters) is in the sim reach set, in range, all 93 calls', () => {
    let kept = 0
    for (const c of calls) {
      const start = map.navAreas.find((a) => a.id === c.area) ?? null
      expect(start).not.toBeNull()
      const spots = spotsInReach(
        map.navAreas,
        map.hidingSpots,
        map.hidingSpotAreas,
        c.pos,
        start,
        c.range,
      )
      for (const k of c.cands) {
        kept++
        const hit = spots.some(
          (s) =>
            Math.abs(s[0] - k[0]) < 0.6 &&
            Math.abs(s[1] - k[1]) < 0.6 &&
            Math.abs(s[2] - k[2]) < 0.6,
        )
        expect(hit).toBe(true)
      }
    }
    expect(kept).toBe(365)
  })
  it('the reach is a real restriction: on range 1000 about a third of the straight-line spots are not in reach', () => {
    let sl = 0
    let outside = 0
    for (const c of calls.filter((x) => x.range === 1000)) {
      const start = map.navAreas.find((a) => a.id === c.area) ?? null
      const reach = spotsInReach(
        map.navAreas,
        map.hidingSpots,
        map.hidingSpotAreas,
        c.pos,
        start,
        c.range,
      )
      for (const s of map.hidingSpots) {
        if (Math.hypot(s[0] - c.pos[0], s[1] - c.pos[1], s[2] - c.pos[2]) > 1000) continue
        sl++
        if (!reach.includes(s)) outside++
      }
    }
    expect(outside / sl).toBeGreaterThan(0.25)
    expect(outside / sl).toBeLessThan(0.45)
  })
  it('areaAt finds the oracle last-known area for most calls (a stand-in, [U])', () => {
    let hit = 0
    for (const c of calls) if (areaAt(map.navAreas, c.pos)?.id === c.area) hit++
    expect(hit / calls.length).toBeGreaterThan(0.6)
  })
})
