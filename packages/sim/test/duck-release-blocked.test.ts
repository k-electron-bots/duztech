import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Bsp, type BspData } from '../src/bsp'
import { newPlayerMove, stepPlayer } from '../src/movement'
import { requireValue } from './support/require-value'

/**
 * Row 1.363: a duck release that is BLOCKED (PM_UnDuck's trace starts solid) must leave the transition
 * unfinished for as long as the button stays released - the reference's finish check (pm_shared.cpp:2164)
 * sits in the IN_DUCK-held branch, so the else branch (PM_UnDuck, :2212) never finishes, even when the
 * timer crosses the threshold on a released row.
 * Rig: duel/duck-release-blocked (2026-12-10, retail HLDS + ReGameDLL 1f16a7f): seat 1 presses duck at
 * row 30 under a synthetic 150 x 44 x 8 box whose underside is 80u above the floor (8u standing clearance,
 * so the +18 undock lift does not fit), releases at row 70 (timer 600, H80-40) or 71 (timer 590, H80-41).
 * MEASURED: both legs stay bInDuck=1, FL_DUCKING clear, origin pinned at -27.9688 through row 119
 * (timer 110), n=2 byte-identical for H80-40; the open control undocks with the +18 pop at row 70.
 * The sim ceiling is the same synthetic-slab construction as duck-hull-oracle.test.ts.
 */
const D = './fixtures/oracle/duel/duck-release-blocked/'
const FL_DUCKING = 16384
const FL_ONGROUND = 512
const FEET = -63.9688 // rig floor: origin -27.9688 minus the standing hull offset 36
const ORIGIN_Z = -27.9688
const SLAB_H = 80 // the rig box underside above the floor

/** Floor at FEET, ceiling at FEET + SLAB_H across the whole play area (the player never moves horizontally). */
function slabBsp(): Bsp {
  const planes: number[][] = []
  const nodes: number[][] = []
  const plane = (axis: 0 | 2, d: number) => {
    planes.push(axis === 0 ? [1, 0, 0, d, 0] : [0, 0, 1, d, 2])
    return planes.length - 1
  }
  const tree = (off: number) => {
    const base = nodes.length
    nodes.push([plane(2, FEET + off), base + 1, -2])
    nodes.push([plane(2, FEET + SLAB_H - off), -2, -1])
    return base
  }
  const h1 = tree(36)
  const h3 = tree(18)
  return new Bsp({
    planes,
    nodes: [[0, -1, -1]],
    clipnodes: nodes,
    leafContents: [-1],
    heads: [0, h1, h1, h3],
  } as BspData)
}

/** Open floor, no ceiling (the control leg). */
function openBsp(): Bsp {
  const planes = [[0, 0, 1, FEET + 36, 2]]
  const clipnodes = [[0, -1, -2]]
  return new Bsp({
    planes,
    nodes: [[0, -1, -1]],
    clipnodes,
    leafContents: [-1],
    heads: [0, 0, 0, 0],
  } as unknown as BspData)
}

const inputs = (file: string) =>
  readFileSync(new URL(`${D}${file}`, import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .map((l) => l.split(',').map(Number))
const outCsv = (file: string) => {
  const lines = readFileSync(new URL(`${D}${file}`, import.meta.url), 'utf8')
    .trim()
    .split('\n')
  const head = (lines[0] as string).split(',')
  const col = (n: string) => head.indexOf(n)
  return { col, rows: lines.slice(1).map((l) => l.split(',').map(Number)) }
}

function replay(bsp: Bsp, inp: number[][]) {
  const m = newPlayerMove([-2499.99, -987.99, FEET], 0)
  const states: {
    ducking: boolean
    ducked: boolean
    z: number
    duckTime: number
    onGround: boolean
  }[] = []
  for (const r of inp) {
    stepPlayer(
      bsp,
      m,
      {
        forward: 0,
        side: 0,
        jump: false,
        duck: ((r[3] as number) & 4) !== 0,
        walk: false,
        yaw: 0,
        pitch: 0,
      },
      250,
      (r[6] as number) / 1000,
    )
    states.push({
      ducking: m.ducking,
      ducked: m.ducked,
      z: m.pos[2],
      duckTime: m.duckTime,
      onGround: m.onGround,
    })
  }
  return states
}

describe('row 1.363: blocked duck release never finishes while released (rig duck-release-blocked)', () => {
  it('H80-40: release at the threshold row (timer 600) stays unfinished and pinned through row 119', () => {
    const ref = outCsv('H80-40-r1.out1.csv')
    const states = replay(slabBsp(), inputs('hold40.csv'))
    expect(states).toHaveLength(120)
    states.forEach((s, n) => {
      const o = ref.rows[n] as number[]
      // The reference never sets FL_DUCKING and never moves (README: all 120 rows oz -27.9688).
      expect(s.ducked, `row ${n} ducked`).toBe(false)
      expect(((o[ref.col('flags')] as number) & FL_DUCKING) !== 0, `row ${n} ref FL_DUCKING`).toBe(
        false,
      )
      expect(Math.abs(s.z - ((o[ref.col('oz')] as number) - 36)), `row ${n} z`).toBeLessThanOrEqual(
        1e-4,
      )
      if (n >= 30) expect(s.ducking, `row ${n} ducking`).toBe(true)
      // The timer drains untouched by the blocked release: 1000 at the press row, -10 per row after.
      if (n >= 31) expect(s.duckTime, `row ${n} timer`).toBe(1000 - 10 * (n - 30))
    })
    // The boundary the fixture is built around: row 70 sits AT 600 (not below), row 71 crosses to 590.
    expect(states[70]?.duckTime).toBe(600)
    expect(states[71]?.duckTime).toBe(590)
    expect(states[119]?.duckTime).toBe(110)
  })

  it('H80-41: release ON the threshold-crossing row (timer 600 -> 590) still never finishes', () => {
    const ref = outCsv('H80-41-r1.out1.csv')
    const states = replay(slabBsp(), inputs('hold41.csv'))
    states.forEach((s, n) => {
      const o = ref.rows[n] as number[]
      expect(s.ducked, `row ${n} ducked`).toBe(false)
      expect(Math.abs(s.z - ((o[ref.col('oz')] as number) - 36)), `row ${n} z`).toBeLessThanOrEqual(
        1e-4,
      )
      if (n >= 30) expect(s.ducking, `row ${n} ducking`).toBe(true)
    })
    expect(states[119]?.duckTime).toBe(110)
  })

  it('open-40 control: with headroom the same release undocks with the +18 pop and falls back', () => {
    const ref = outCsv('open-40-r1.out1.csv')
    const states = replay(openBsp(), inputs('hold40.csv'))
    states.forEach((s, n) => {
      const o = ref.rows[n] as number[]
      expect(s.ducked, `row ${n} ducked`).toBe(false)
      expect(((o[ref.col('flags')] as number) & FL_DUCKING) !== 0, `row ${n} ref FL_DUCKING`).toBe(
        false,
      )
      expect(s.onGround, `row ${n} ground`).toBe(
        ((o[ref.col('flags')] as number) & FL_ONGROUND) !== 0,
      )
      // The pop and the fall run the pinned gravity path; compare per-row against the reference.
      expect(Math.abs(s.z - ((o[ref.col('oz')] as number) - 36)), `row ${n} z`).toBeLessThanOrEqual(
        0.05,
      )
      if (n >= 70) {
        expect(s.ducking, `row ${n} ducking`).toBe(false)
        expect(s.duckTime, `row ${n} timer`).toBe(0)
      }
    })
    // The pop lands the origin 18 up on the release row (README: proposed z -9.9688).
    expect(requireValue(states[70], 'states[70]').z).toBeGreaterThan(FEET + 17)
  })

  it('air arm: a released duck mid-transition never finishes airborne under a blocked undock [R @1f16a7f]', () => {
    // Source-derived pin (no rig fixture covers the airborne blocked edge): the finish check with its
    // airborne disjunct (pm_shared.cpp:2164 `|| onground == -1`) sits in the same IN_DUCK-held branch, so a
    // RELEASED airborne transition must not finish either - the else branch (PM_UnDuck, :2212) runs the
    // blocked trace instead. Construction: run off a 10u pit lip while mid-transition under an 80u ceiling
    // that spans both floors - the lifted standing hull (feet + 18 + 72) never fits and the top-fixed
    // placement would put the feet under the pit floor, so the undock stays blocked through the fall and
    // after landing, exactly the H80 state reached from the air instead of the floor.
    const X0 = -2499.99
    const EDGE = X0 + 10
    const PIT = 10
    const pitBsp = (): Bsp => {
      const planes: number[][] = []
      const nodes: number[][] = []
      const plane = (axis: 0 | 2, d: number) => {
        planes.push(axis === 0 ? [1, 0, 0, d, 0] : [0, 0, 1, d, 2])
        return planes.length - 1
      }
      const tree = (off: number) => {
        const base = nodes.length
        nodes.push([plane(0, EDGE + 16), base + 1, base + 3]) // past the lip -> pit; before -> floor
        nodes.push([plane(2, FEET - PIT + off), base + 2, -2]) // pit floor
        nodes.push([plane(2, FEET + SLAB_H - off), -2, -1]) // ceiling over the pit
        nodes.push([plane(2, FEET + off), base + 4, -2]) // floor
        nodes.push([plane(2, FEET + SLAB_H - off), -2, -1]) // ceiling over the floor
        return base
      }
      const h1 = tree(36)
      const h3 = tree(18)
      return new Bsp({
        planes,
        nodes: [[0, -1, -1]],
        clipnodes: nodes,
        leafContents: [-1],
        heads: [0, h1, h1, h3],
      } as BspData)
    }
    const bsp = pitBsp()
    const m = newPlayerMove([X0, -987.99, FEET], 0)
    const states: {
      ducking: boolean
      ducked: boolean
      z: number
      duckTime: number
      onGround: boolean
    }[] = []
    let firstAir = -1
    for (let n = 0; n < 100; n++) {
      // Duck pressed at row 8 while running; released on the row after the first airborne row (the held
      // finish would fire that row, per the duck-ledge pin - this is the discriminating frame).
      const duck = n >= 8 && (firstAir < 0 || n <= firstAir)
      stepPlayer(
        bsp,
        m,
        { forward: 1, side: 0, jump: false, duck, walk: false, yaw: 0, pitch: 0 },
        250,
        0.01,
      )
      if (firstAir < 0 && !m.onGround) firstAir = n
      states.push({
        ducking: m.ducking,
        ducked: m.ducked,
        z: m.pos[2],
        duckTime: m.duckTime,
        onGround: m.onGround,
      })
    }
    // The walk-off lands mid-transition, well before the 600 ms threshold (press row 8, fall ~row 34).
    expect(firstAir).toBeGreaterThan(8)
    expect(firstAir).toBeLessThan(48)
    // The 10u fall gives a clear airborne stretch before the pit floor.
    const airStretch = states.slice(firstAir).findIndex((s) => s.onGround)
    expect(airStretch).toBeGreaterThan(8)
    states.forEach((s, n) => {
      expect(s.ducked, `row ${n} ducked`).toBe(false)
      if (n >= 8) {
        expect(s.ducking, `row ${n} ducking`).toBe(true)
        expect(s.duckTime, `row ${n} timer`).toBe(1000 - 10 * (n - 8))
      }
      // No +18 pop on the released airborne rows: the feet only ever go DOWN from the floor.
      if (firstAir >= 0 && n > firstAir) expect(s.z, `row ${n} z`).toBeLessThan(FEET + 5)
    })
    // Landed on the pit floor, still mid-transition: the H80 pinned state reached from the air.
    expect(states[99]?.onGround).toBe(true)
    expect(Math.abs((states[99]?.z ?? 0) - (FEET - PIT))).toBeLessThanOrEqual(0.05)
    expect(states[99]?.duckTime).toBe(1000 - 10 * (99 - 8))
  })

  it('consistency: holding through the threshold finishes at the same row as before the gate', () => {
    const hold = inputs('hold40.csv').map((r, n) => (n >= 30 ? [0, 0, 0, 4, 0, 0, 10, 0, 4] : r))
    const states = replay(slabBsp(), hold)
    // Timer crosses below 600 at row 71 while held: the finish fires there, under the ceiling.
    expect(states[70]?.ducked).toBe(false)
    expect(states[71]?.ducked).toBe(true)
    // And a re-press after a blocked release finishes at once (timer already crossed).
    const repress = inputs('hold40.csv').map((r, n) => (n >= 90 ? [0, 0, 0, 4, 0, 0, 10, 0, 4] : r))
    const st2 = replay(slabBsp(), repress)
    expect(st2[89]?.ducked).toBe(false)
    expect(st2[90]?.ducked).toBe(true)
  })
})
