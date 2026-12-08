import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Knife stab port acceptance suite (row 1.166; wpn_knife.cpp Stab :471-586), judge-released 2026-12-06.
// DOMAIN LABEL (judge 12-08): these cells are ENTITY-domain - the fallback's target is the victim's
// entity collision box (50 tall ducked, row 1.326), expanded by the sweep hull; the WORLD hull 3 (36,
// bsp) is a separate domain.
// Fixture-driven: every pinned cell reads its expected damage from the victim hp drop in the capture's
// out.csv and its expected LINE/FINAL frac + hitgroup from the capture's trace.txt (DUZKNIFE/DUZKNIFE2
// lines, binary ground truth from the reference dll source build). No expected value is re-typed here.
//
// Cells (the judge's acceptance list): the 24u control (195 hg2), the hull-fallback reach sweep
// 36..64u (195 hg0, frac = (d-32)/32), the 68u miss (ent -1), the y180 facing-victim contact cells
// (d20 260 hg1, d24 startsolid whiff, d28/32/36 65 hg5) and the two backstab hitgroup cells
// (head 780 hg1, stomach 243 hg3, the x3 stacking AFTER the x3, truncating 243.75 to 243).
//
// PARKED (it.fails) under ONEHANDED_FRAME0_ARM, 8 cells. Reasons re-stated 12-06 against the revised baked table + live pose
// (judge-ruled):
//  (a) unp-d24-p0, ext-y180-d20-p0, bs-y0-d24-p30: frac pins off by 0.008-0.027 (box entry planes 0.26-0.86u from the captures).
//  (b) ext-y180-d24-p0: the sim deals 260 where the capture whiffs. The melee startsolid check (hitboxContains in game.ts) runs on
//      the BAKED table while the line trace runs the live pose: a port gap.
//  (c) ext-y180-d28/d32/d36-p0 (arm shadow: sim head 260 vs capture arm 65) and bs-y0-d24-pm10 (sim miss vs capture 780): the
//      capture victim pose (arm 27u forward at eye height) is not what the join-state pose reproduces.
// Reopen triggers: (i) a startsolid-on-live-boxes follow-up, then re-check the 9 live cells; (ii) victim-pose-state matching by
// replaying the recorded gaitYaw/pitch/blend instead of the pin-teleport latch.
// 12-06: the 7 unp-d36..d64 cells un-parked, they pass against the revised baked table + live pose (pose/runtime).
const ONEHANDED_FRAME0_ARM = new Set([
  'unp-d24-p0',
  'ext-y180-d20-p0',
  'ext-y180-d24-p0',
  'ext-y180-d28-p0',
  'ext-y180-d32-p0',
  'ext-y180-d36-p0',
  'bs-y0-d24-pm10',
  'bs-y0-d24-p30',
])

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures/oracle/melee-stab-linepath')
type Row = Record<string, string>
const parse = (f: string): Row[] => {
  const [h, ...lines] = readFileSync(resolve(DIR, f), 'utf8').trim().split('\n')
  const cols = (h as string).split(',')
  return lines.map((l) => Object.fromEntries(l.split(',').map((v, i) => [cols[i] as string, v])))
}
const FEET_OFFSET = 36.0312 // capture origin z is feet + 36.03

/** frac/hg/ent from one DUZKNIFE line, plus startsolid from its DUZKNIFE2 companion when present. */
interface TracePin {
  line: { frac: number; hg: number; ent: number; startSolid: boolean | null }
  final: { frac: number; hg: number; ent: number }
}
const tracePin = (name: string): TracePin => {
  const t = readFileSync(resolve(DIR, `${name}.trace.txt`), 'utf8')
  const grab = (stage: 'LINE' | 'FINAL') => {
    const m = t.match(new RegExp(`DUZKNIFE Stab ${stage} frac=([0-9.]+) hg=(-?\\d+) ent=(-?\\d+)`))
    if (!m) throw new Error(`no DUZKNIFE ${stage} line in ${name}.trace.txt`)
    return { frac: Number(m[1]), hg: Number(m[2]), ent: Number(m[3]) }
  }
  const ss = t.match(/DUZKNIFE2 Stab LINE .* startsolid=(\d)/)
  return {
    line: { ...grab('LINE'), startSolid: ss ? ss[1] === '1' : null },
    final: grab('FINAL'),
  }
}

interface Cell {
  name: string
  att: [number, number, number]
  attPitch: number
  vic: [number, number, number]
  vicYaw: number
  vicPitch: number
  dmg: number
  pin: TracePin
}
const load = (name: string): Cell => {
  const rows = parse(`${name}.out.csv`)
  const e1 = rows.filter((r) => r.ent === '1')
  const e2 = rows.filter((r) => r.ent === '2')
  // Victim hp is a real reading in these captures (not pinned): damage = the first health drop.
  let prev = Number((e2[0] as Row).health)
  let dmg = 0
  for (const r of e2) {
    const hp = Number(r.health)
    if (hp < prev) {
      dmg = prev - hp
      break
    }
    prev = hp
  }
  const a = e1[Math.min(300, e1.length - 1)] as Row
  const v = e2[Math.min(300, e2.length - 1)] as Row
  return {
    name,
    att: [Number(a.ox), Number(a.oy), Number(a.oz) - FEET_OFFSET],
    attPitch: Number(a.pitch),
    vic: [Number(v.ox), Number(v.oy), Number(v.oz) - FEET_OFFSET],
    vicYaw: Number(v.yaw),
    vicPitch: Number(v.pitch),
    dmg,
    pin: tracePin(name),
  }
}

/** The trace the melee port records on the game for its last stab (test hook, see game.ts). */
interface MeleeTrace {
  stab: boolean
  startSolid: boolean
  lineFrac: number
  lineGroup: string | null
  finalFrac: number
  finalGroup: string | null
  viaHull: boolean
}

const HG_TO_GROUP: Record<number, string> = {
  1: 'head',
  2: 'chest',
  3: 'stomach',
  4: 'arms',
  5: 'arms',
  6: 'legs',
  7: 'legs',
}

const play = (c: Cell): { dmg: number; trace: MeleeTrace } => {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T') as Player
  const b = g.addPlayer(2, 'b', 'CT') as Player
  g.step()
  a.slot = 3
  b.armor = 0
  b.helmet = false
  b.health = 300
  const put = (p: Player, pos: [number, number, number]) => {
    p.move.pos = [...pos]
    p.move.vel = [0, 0, 0]
  }
  put(a, c.att)
  put(b, c.vic)
  const set = (p: Player, yaw: number, pitch: number, fire: boolean, scope: boolean) => {
    p.input = {
      ...p.input,
      fire,
      firePresses: fire ? 1 : 0,
      scope,
      cmd: { ...p.input.cmd, yaw, pitch },
    }
  }
  set(b, c.vicYaw, c.vicPitch, false, false)
  set(a, 0, c.attPitch, false, false)
  for (let i = 0; i < 30; i++) g.step() // body yaw settles, no attack
  set(a, 0, c.attPitch, false, true)
  g.step()
  const trace = (g as unknown as { lastMeleeTrace?: MeleeTrace }).lastMeleeTrace
  if (!trace) throw new Error('melee trace hook missing: the stab port has not landed')
  return { dmg: 300 - b.health, trace }
}

const CELLS = [
  // 24u control: line hit, chest, backstab x3 (stab-damage-unpinned.md).
  'unp-d24-p0',
  // Hull-fallback reach sweep: line miss, duck-hull fallback, frac = (d-32)/32, hg0 (generic x1).
  'unp-d36-p0',
  'unp-d40-p0',
  'unp-d44-p0',
  'unp-d48-p0',
  'unp-d56-p0',
  'unp-d60-p0',
  'unp-d64-p0',
  // Reach limit: 68u misses entirely (ent -1, no damage).
  'unp-d68-p0',
  // Facing victim (yaw 180): past the arm at 20u the line hits the head (65 x4 = 260);
  // at 24u the eye starts inside the arm box (startsolid -> frac 1.0 whiff, no damage);
  // 28/32/36u hit the arm surface 27.0u in front of the origin (65 hg5).
  'ext-y180-d20-p0',
  'ext-y180-d24-p0',
  'ext-y180-d28-p0',
  'ext-y180-d32-p0',
  'ext-y180-d36-p0',
  // Backstab x3 STACKS with the hitgroup multiplier: head 65 x3 x4 = 780, stomach 65 x3 x1.25 = 243.75 -> 243.
  'bs-y0-d24-pm10',
  'bs-y0-d24-p30',
]

const pin = (name: string, run: () => void) =>
  (ONEHANDED_FRAME0_ARM.has(name) ? it.fails : it)(name, run)

describe('knife stab port acceptance (row 1.166, melee-stab-linepath fixtures)', () => {
  it('covers exactly the judge-released cells', () => {
    expect(CELLS.length).toBe(16)
    expect(new Set(CELLS).size).toBe(16)
  })
  for (const name of CELLS) {
    const c = load(name)
    pin(name, () => {
      const { dmg, trace } = play(c)
      expect(dmg, 'victim health drop').toBe(c.dmg)
      // Damage lands iff the FINAL frac < 1.0 (the port's gate); the fixture's hp drop agrees.
      expect(trace.finalFrac < 1, 'damage gate agrees with the fixture').toBe(c.dmg > 0)
      expect(trace.lineFrac, 'LINE frac').toBeCloseTo(c.pin.line.frac, 2)
      expect(trace.finalFrac, 'FINAL frac').toBeCloseTo(c.pin.final.frac, 2)
      if (c.pin.line.startSolid !== null)
        expect(trace.startSolid, 'LINE startsolid').toBe(c.pin.line.startSolid)
      if (c.pin.final.hg === 0 && c.pin.final.ent > 0) {
        // hg0 with an entity = the hull fallback (duck hull vs the collision box, generic x1).
        expect(trace.viaHull, 'hull fallback path').toBe(true)
      } else if (c.pin.final.ent > 0) {
        expect(trace.finalGroup, 'hitgroup').toBe(HG_TO_GROUP[c.pin.final.hg])
        expect(trace.viaHull, 'line path, no hull fallback').toBe(false)
      }
    })
  }
})
