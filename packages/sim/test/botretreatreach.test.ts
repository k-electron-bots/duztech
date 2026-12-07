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
  it('2D gate: a neighbour whose closest point is 700 away is out at range 500, in with the bot 400 closer', () => {
    // the chain cost (centre to centre, 700) is under 1.5 x 500, so only the 2D gate decides here
    const a = box(1, 0, 0, 100, 100, [[], [2], [], []])
    const b = box(2, 700, 0, 800, 100)
    expect(areasInReach([a, b], a, [0, 50, 0], 500)).toEqual(new Set([1]))
    expect(areasInReach([a, b], a, [300, 50, 0], 500)).toEqual(new Set([1, 2]))
  })
  it('2D gate ignores z: an area far below but 2D-close is in', () => {
    const a = box(1, 0, 0, 100, 100, [[], [2], [], []])
    const b: ReachArea = {
      id: 2,
      lo: [200, 0, -900],
      hi: [300, 100, -900],
      conns: [[], [], [], []],
    }
    expect(areasInReach([a, b], a, [50, 50, 0], 300).has(2)).toBe(false) // chain cost carries z: 250 across, 900 down
    expect(areasInReach([a, b], a, [50, 50, 0], 700).has(2)).toBe(true) // 2D 100 < 700, chain 933 <= 1050
  })
  it('chain gate only: 2D-close areas, chain over 1.5 x range', () => {
    // range 200 (chain cap 300), bot at x 100. Area 3 is 190 away in 2D (inside the 2D gate) but its chain cost is
    // 100 (1 -> 2) + 240 (2 -> 3) = 340 > 300, so only the chain gate keeps it out. At range 230 (cap 345) it is in.
    const a = box(1, 0, 0, 100, 100, [[], [2], [], []])
    const b = box(2, 100, 0, 200, 100, [[], [3], [], []])
    const c = box(3, 290, 0, 490, 100)
    expect(areasInReach([a, b, c], a, [100, 50, 0], 200)).toEqual(new Set([1, 2]))
    expect(areasInReach([a, b, c], a, [100, 50, 0], 230)).toEqual(new Set([1, 2, 3]))
  })
  it('mark on first sight: an area that failed the chain gate via its first parent is not re-added via a shorter second parent', () => {
    // range 200 (cap 300), bot at (50,50). Area 1 lists P1 then P2. X touches both: via P1 the chain is
    // 280 + 206 = 486 (out), via P2 it is 100 + 100 = 200 (would be in). The source marked X on first sight, so X stays out.
    const a = box(1, 0, 0, 100, 100, [[], [10, 11], [], []])
    const p1 = box(10, 230, 0, 430, 100, [[], [12], [], []])
    const p2 = box(11, 0, 100, 100, 200, [[], [12], [], []])
    const x = box(12, 100, 100, 200, 200)
    expect(areasInReach([a, p1, p2, x], a, [50, 50, 0], 200)).toEqual(new Set([1, 10, 11]))
  })
  it('range gate is strict: an area exactly at range is out', () => {
    const a = box(1, 0, 0, 100, 100, [[], [2], [], []])
    const b = box(2, 500, 0, 600, 100)
    expect(areasInReach([a, b], a, [0, 50, 0], 500)).toEqual(new Set([1]))
    expect(areasInReach([a, b], a, [1, 50, 0], 500)).toEqual(new Set([1, 2]))
  })
  it('BFS order is kept: nearer areas come first', () => {
    const a = box(1, 0, 0, 100, 100, [[], [2], [], []])
    const b = box(2, 100, 0, 200, 100, [[], [3], [], []])
    const c = box(3, 200, 0, 300, 100)
    expect([...areasInReach([a, b, c], a, [100, 50, 0], 1000)]).toEqual([1, 2, 3])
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
  it('the oracle kept list is an ordered subsequence of the sim in-range in-reach list, all 93 calls', () => {
    for (const c of calls) {
      const start = map.navAreas.find((a) => a.id === c.area) ?? null
      const list = spotsInReach(
        map.navAreas,
        map.hidingSpots,
        map.hidingSpotAreas,
        c.pos,
        start,
        c.range,
      ).filter((s) => Math.hypot(s[0] - c.pos[0], s[1] - c.pos[1], s[2] - c.pos[2]) <= c.range)
      let j = 0
      for (const k of c.cands) {
        while (
          j < list.length &&
          !(
            Math.abs((list[j] as Vec3)[0] - k[0]) < 0.6 &&
            Math.abs((list[j] as Vec3)[1] - k[1]) < 0.6 &&
            Math.abs((list[j] as Vec3)[2] - k[2]) < 0.6
          )
        )
          j++
        expect(j).toBeLessThan(list.length)
        j++
      }
    }
  })
  it('areaAt (a [U] stand-in for the last known area) matches the oracle area on exactly 83 of 93 calls', () => {
    let hit = 0
    for (const c of calls) if (areaAt(map.navAreas, c.pos)?.id === c.area) hit++
    expect(hit).toBe(83)
  })
})
