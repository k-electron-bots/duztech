import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Bsp, type BspData } from '../src/bsp'
import { newPlayerMove, stepPlayer } from '../src/movement'

/**
 * Row 1.325: WHICH hull the mover traces with while ducking. hull selection timing, measured with an ENTITY probe.
 * Rig: duel/duck-hull (#914, cs.so eda30cec): a victim walks into a runtime low-ceiling brush (DUZ_BRUSH, an ENTITY) and ducks under it. MEASURED, n=2 r1 = r2.
 * Source: usehull is pure pmove state (pm_shared.cpp:2152-2210): hull 1 (standing) while bInDuck for the 400 ms, hull 3 from the completion edge (FL_DUCKING), at once when
 * airborne; PM_UnDuck keeps hull 1 / the ducked state under a ceiling.
 *
 * Domain: these cells are WORLD-domain state machine rows (usehull per command, FL_DUCKING edge, origin step, progress blocked while standing). The sim ceiling here is a
 * synthetic world slab, so the entity clamp coordinates and the entity clearance numbers (H=56 pass, 52 pass, 48 and 50 block) are NOT asserted; the ducked ENTITY box
 * height (50) is pinned in player-collision.test.ts. The rig edge x -2340 makes the standing hull stop at -2356.03; the sim slab uses the same edge only to keep the
 * walk geometry identical.
 */
const D = './fixtures/oracle/duel/duck-hull/'
const FL_DUCKING = 16384
const FEET = -63.9688 // rig floor origin -27.9688 minus the standing hull offset 36
const SLAB_X0 = -2340
const SLAB_X1 = SLAB_X0 + 150
const SLAB_H = 56

/** Floor at FEET, ceiling at FEET + SLAB_H for x in [SLAB_X0, SLAB_X1]. Clip planes are pre-expanded per hull: half width 16, hull top 36 (hull 1) or 18 (hull 3). */
function slabBsp(): Bsp {
  const planes: number[][] = []
  const nodes: number[][] = []
  const plane = (axis: 0 | 2, d: number) => {
    planes.push(axis === 0 ? [1, 0, 0, d, 0] : [0, 0, 1, d, 2])
    return planes.length - 1
  }
  const tree = (off: number) => {
    const base = nodes.length
    nodes.push([plane(2, FEET + off), base + 1, -2]) // above the floor plane: next, below: solid
    nodes.push([plane(0, SLAB_X0 - 16), base + 2, -1]) // past the slab start: next, before it: open
    nodes.push([plane(0, SLAB_X1 + 16), -1, base + 3]) // past the slab end: open, inside the span: ceiling
    nodes.push([plane(2, FEET + SLAB_H - off), -2, -1]) // above the ceiling plane: solid, below: open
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

function csv(file: string): { head: string[]; rows: number[][] } {
  const lines = readFileSync(new URL(`${D}${file}`, import.meta.url), 'utf8')
    .trim()
    .split('\n')
  return {
    head: (lines[0] as string).split(','),
    rows: lines.slice(1).map((l) => l.split(',').map(Number)),
  }
}

function replay(stream: string, out: string) {
  // the input streams have no header row
  const inp = readFileSync(new URL(`${D}${stream}`, import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .map((l) => l.split(',').map(Number))
  const o = csv(out)
  const col = (n: string) => o.head.indexOf(n)
  const bsp = slabBsp()
  const m = newPlayerMove([-2499.99, -987.99, FEET], 0)
  let flagMiss = 0
  let firstFlag = -1
  let maxX = 0
  let maxZ = 0
  let blocked = 0
  let blockedAgree = 0
  const n = Math.min(inp.length, o.rows.length)
  let prevX = m.pos[0]
  let prevRigX = -2499.99
  for (let i = 0; i < n; i++) {
    const r = inp[i] as number[]
    stepPlayer(
      bsp,
      m,
      {
        forward: (r[0] as number) / 400,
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
    const row = o.rows[i] as number[]
    console.log(
      'DBG',
      i,
      m.pos[0].toFixed(4),
      m.ducking,
      m.ducked,
      m.duckTime,
      row[col('ox')],
      row[col('flags')],
    )
    const refDuck = ((row[col('flags')] as number) & FL_DUCKING) !== 0
    if (m.ducked !== refDuck) {
      flagMiss++
      if (firstFlag < 0) firstFlag = i
    }
    maxX = Math.max(maxX, Math.abs(m.pos[0] - (row[col('ox')] as number)))
    maxZ = Math.max(maxZ, Math.abs(m.pos[2] - ((row[col('oz')] as number) - (refDuck ? 18 : 36))))
    // progress blocked while standing: the rig x does not advance on a command that asks for forward motion
    if ((r[0] as number) > 0 && (row[col('ox')] as number) === prevRigX) {
      blocked++
      if (m.pos[0] === prevX) blockedAgree++
    }
    prevX = m.pos[0]
    prevRigX = row[col('ox')] as number
  }
  return { n, flagMiss, firstFlag, maxX, maxZ, blocked, blockedAgree }
}

describe('duck hull selection against the rig (duel/duck-hull cell A, WORLD state machine)', () => {
  const CELLS: [string, string, string][] = [
    ['10 ms r1', 'hullA10.in2.csv', 'hullA56-r1.out2.csv'],
    ['10 ms r2', 'hullA10.in2.csv', 'hullA56-r2.out2.csv'],
    ['40 ms r1', 'hullA40.in2.csv', 'hullA56-40-r1.out2.csv'],
    ['40 ms r2', 'hullA40.in2.csv', 'hullA56-40-r2.out2.csv'],
  ]
  for (const [name, stream, out] of CELLS) {
    it(`hull selection timing, measured with an ENTITY probe: ${name}`, () => {
      const r = replay(stream, out)
      expect(r.n).toBeGreaterThan(130)
      expect(r.flagMiss).toBe(0) // FL_DUCKING edge on the rig row (press + 410 ms at 10 ms commands), release under the slab stays ducked, release in the open stands
      expect(r.maxZ).toBeLessThan(1e-3) // origin z, including the -18 centre step on the flip command and the +18 on the standing release
      expect(r.maxX).toBeLessThan(0.01) // rig prints 4 decimals; observed worst 0.004
      expect(r.blocked).toBeGreaterThanOrEqual(7) // forward commands with no progress: blocked while standing against the slab, as the rig
      expect(r.blockedAgree).toBe(r.blocked)
    })
  }
})
