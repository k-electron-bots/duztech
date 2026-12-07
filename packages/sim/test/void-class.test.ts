import { beforeEach, describe, expect, it } from 'vitest'
import { botThink } from '../src/bot'
import { botHear } from '../src/botsense'
import { noticeLive } from '../src/botnoticable'
import { DT } from '../src/constants'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Void class (row 1.223; the replacement for the superseded "nobody ends outside the arena box" pin, judge row 1.236 triage).
// The oracle has no kill plane and no box (rig probe #651): a bot that walks or is knocked off a plateau lip falls alive and
// may end below the floor. So this file asserts NO box and NO kill plane. It guards what the box pin also caught: a bot that
// leaves the map by a non-physical path. Same pooled run as bot.test.ts: 30 seeds, 6v6, 3600 ticks (the same loop, 36 s at the
// 100 Hz tick), bot skill 0.6.
//   1. Every player position is finite on every tick.
//   2. Continuity: per tick per alive player, displacement <= CONTINUITY_MAX. The bound is the physics maximum: movement.ts
//      clamps every velocity axis to +-2000 u/s (MAX_VELOCITY, terminal fall speed and knockback included), so one tick moves at
//      most 2000 * sqrt(3) * DT = 34.6 u; the bound is that times a stated 1.05 slack. Ticks where the player is dead, was dead,
//      or the round resets (freeze phase start, respawn) are not movement and are skipped.
//   3. Exit classification: a player seen below z -400 or outside x -3100..-480 (a harness tolerance used only to pick which
//      players to classify, never asserted as a boundary, like the -2048 void rule in the hunt) must have left from a recorded
//      last on-ground position, with every tick since then airborne (a continuous fall, no teleport), and that takeoff must
//      fall in a named class. Takeoff classes are harness coordinate tolerances, not source values (same as #681):
//      bank slope = z 128-208 at x -2558..-2448; pit strip = |y - 34| <= 8; south lip = y <= -1000 and z >= 200;
//      east lip = x > -1200 and z >= 200;
//      west lip = x < -2600 and z >= 200 (tested in that order, first match wins; classes can overlap at y 26-42 and the pit strip wins there, as s30's takeoff
//      (-955, 38, 224) shows, so class counts are NOT a causal split; the east-lip rows in docs/sims-eval-falls-ab.md are at y -61 to -103);
//      everything else is `other` and is listed one by one (an exit from `other` fails).
//      Every landed fall event is checked the same way: it needs a takeoff and a continuous airborne path.
//   4. Void exits and falls per 30 seeds are logged, not asserted. The bar itself is the 120-seed falls arm: 0 void falls per 120
//      seeds, each classed; the 60-paired-seed cell is the #666 gate; owner row 1.223.
// Result on main d58f90a (30 seeds, 3600 ticks): 0 void exits and 4 landed falls, already done: s16 t2322 p2 (other, from -1131,-80,112),
// s22 t3353 p1, s27 t1846 p101 and s30 t2850 p4 (pit strip), none fatal. The mutant test on the pooled loop forces a 500 u jump and a
// teleport below z -400 on seed 1 and requires the loop itself to go red.
// The pure checkers below are exercised on synthetic paths so the mutants are real: a one-tick 500 u jump goes red in (2), a
// player outside the box with no continuous airborne path (a teleport) goes red in (3), and dropping the airborne requirement
// is caught by the teleport case.

const CONTINUITY_MAX = 2000 * Math.sqrt(3) * DT * 1.05

type V3 = readonly number[]

export function takeoffClass(
  p: V3,
): 'bank slope' | 'pit strip' | 'south lip' | 'east lip' | 'west lip' | 'other' {
  const [x = 0, y = 0, z = 0] = p
  if (x >= -2558 && x <= -2448 && z >= 128 && z <= 208) return 'bank slope'
  if (Math.abs(y - 34) <= 8) return 'pit strip'
  if (y <= -1000 && z >= 200) return 'south lip'
  if (x > -1200 && z >= 200) return 'east lip'
  if (x < -2600 && z >= 200) return 'west lip'
  return 'other'
}

export function outside(p: V3): boolean {
  const [x = 0, , z = 0] = p
  return z < -400 || x < -3100 || x > -480
}

export interface Track {
  last: V3 | null // last on-ground position
  airborneSince: number // ticks airborne since last ground (-1 = on ground / unknown)
  prev: V3 | null
  prevAlive: boolean
}

export function newTrack(): Track {
  return { last: null, airborneSince: -1, prev: null, prevAlive: false }
}

/** One observation. Returns a list of violations (empty when physical). `reset` marks round-reset ticks. */
export function observeTick(
  tr: Track,
  pos: V3,
  alive: boolean,
  onGround: boolean,
  reset: boolean,
): string[] {
  const bad: string[] = []
  if (!pos.every(Number.isFinite)) bad.push('non-finite position')
  const moved = tr.prev && tr.prevAlive && alive && !reset
  if (moved && tr.prev) {
    const d = Math.hypot(
      (pos[0] ?? 0) - (tr.prev[0] ?? 0),
      (pos[1] ?? 0) - (tr.prev[1] ?? 0),
      (pos[2] ?? 0) - (tr.prev[2] ?? 0),
    )
    if (d > CONTINUITY_MAX)
      bad.push(`jump ${d.toFixed(1)} u in one tick (max ${CONTINUITY_MAX.toFixed(1)})`)
  }
  if (!alive || reset || !tr.prevAlive) {
    tr.last = null
    tr.airborneSince = -1
  }
  if (alive) {
    if (onGround) {
      tr.last = [...pos]
      tr.airborneSince = 0
    } else if (tr.last && tr.airborneSince >= 0) tr.airborneSince++
    else tr.airborneSince = -1
  }
  tr.prev = [...pos]
  tr.prevAlive = alive
  return bad
}

/** Classify an exit or a landed fall: needs a takeoff and a continuous airborne path since it. Returns the class or a failure. */
export function classifyExit(
  tr: Track,
): { ok: true; cls: string; from: V3 } | { ok: false; why: string } {
  if (!tr.last) return { ok: false, why: 'no on-ground takeoff recorded (non-physical exit)' }
  if (tr.airborneSince < 1)
    return { ok: false, why: 'position left the floor without an airborne path' }
  return { ok: true, cls: takeoffClass(tr.last), from: tr.last }
}

function runPooled(seeds: number[], ticks: number, tamper?: (g: Game, t: number) => void) {
  const exits: string[] = []
  const falls: string[] = []
  const others: string[] = []
  const failures: string[] = []
  for (const seed of seeds) {
    const g = new Game(loadArena(), seed)
    g.awaitingStart = false
    const rng = new Rng(seed)
    for (let i = 0; i < 6; i++) {
      g.addPlayer(i + 1, `t${i}`, 'T', true)
      g.addPlayer(i + 101, `ct${i}`, 'CT', true)
    }
    const tracks = new Map<number, Track>()
    const pre = new Map<number, Track>()
    const seen = new Set<number>()
    let prevPhase = g.phase
    for (let t = 0; t < ticks; t++) {
      for (const p of g.players.values()) botThink(g, p, rng, 0.6)
      const ev = g.step()
      botHear(g, ev, rng)
      tamper?.(g, t)
      const reset = g.phase === 'freeze' && prevPhase !== 'freeze'
      prevPhase = g.phase
      for (const p of g.players.values()) {
        let tr = tracks.get(p.id)
        if (!tr) {
          tr = newTrack()
          tracks.set(p.id, tr)
        }
        pre.set(p.id, { ...tr })
        for (const b of observeTick(tr, p.move.pos, p.alive, p.move.onGround, reset))
          failures.push(`s${seed} t${t} p${p.id}: ${b}`)
        if (p.alive && outside(p.move.pos) && !seen.has(p.id)) {
          seen.add(p.id)
          const c = classifyExit(tr)
          const tag = `s${seed} t${t} p${p.id} exit at ${p.move.pos.map(Math.round)}`
          if (!c.ok) failures.push(`${tag}: ${c.why}`)
          else {
            exits.push(`${tag} from ${c.from.map(Math.round)} (${c.cls})`)
            if (c.cls === 'other') failures.push(`${tag}: takeoff class other`)
          }
        }
      }
      for (const e of ev) {
        if (e.t !== 'fall') continue
        // The landing tick already moved the track; the takeoff and airborne count come from the tick before.
        const c = classifyExit(pre.get(e.id) ?? newTrack())
        const tag = `s${seed} t${t} p${e.id} dmg ${Math.round(e.dmg)} v ${Math.round(e.velocity)} killed ${e.killed}`
        if (!c.ok) failures.push(`${tag}: ${c.why}`)
        else {
          falls.push(`${tag} from ${c.from.map(Math.round)} (${c.cls})`)
          if (c.cls === 'other') others.push(tag)
        }
      }
    }
  }
  return { exits, falls, others, failures }
}

describe('void class: nobody leaves the map by a non-physical path', () => {
  beforeEach(() => noticeLive())

  it('mutant (2): a one-tick 500 u position jump is flagged; a terminal-speed tick is not', () => {
    const tr = newTrack()
    expect(observeTick(tr, [-1500, 0, 100], true, true, false)).toEqual([])
    expect(observeTick(tr, [-1500, 0, 100 - 20], true, false, false)).toEqual([])
    expect(observeTick(tr, [-1500 + 500, 0, 80], true, false, false)[0]).toContain('jump')
  })

  it('mutant (3): a player outside with no airborne path (teleport) fails classification; a lip fall passes', () => {
    const tp = newTrack()
    observeTick(tp, [-1500, 0, 100], true, true, false)
    observeTick(tp, [-1500, 0, -900], true, true, false) // teleported, shows on ground below
    // a teleport that lands "on ground" below: last is the new point, no airborne ticks
    expect(classifyExit(tp)).toMatchObject({ ok: false })
    const nt = newTrack()
    expect(classifyExit(nt)).toMatchObject({ ok: false }) // never on ground
    const fall = newTrack()
    observeTick(fall, [-1000, 34, 224], true, true, false)
    for (let i = 1; i <= 20; i++) observeTick(fall, [-980, 34, 224 - 8 * i], true, false, false)
    expect(classifyExit(fall)).toMatchObject({ ok: true, cls: 'pit strip' })
    const mid = newTrack()
    observeTick(mid, [-1500, -300, 16], true, true, false)
    observeTick(mid, [-1500, -300, 8], true, false, false)
    expect(classifyExit(mid)).toMatchObject({ ok: true, cls: 'other' })
  })

  it('takeoff classes by harness coordinates', () => {
    expect(takeoffClass([-2500, 10, 150])).toBe('bank slope')
    expect(takeoffClass([-1131, 34, 224])).toBe('pit strip')
    // Real rows from docs/sims-eval-falls-ab.md (takeoff x y z): east 2017/1001 and 2011/1001, west 2008/1002 and 2049/1102,
    // south 2041/1000 and 2008/1004.
    expect(takeoffClass([-881, -63, 224])).toBe('east lip')
    expect(takeoffClass([-891, -103, 224])).toBe('east lip')
    expect(takeoffClass([-2700, -44, 224])).toBe('west lip')
    expect(takeoffClass([-2690, -464, 224])).toBe('west lip')
    expect(takeoffClass([-964, -1040, 224])).toBe('south lip')
    expect(takeoffClass([-2040, -1036, 224])).toBe('south lip')
    // Overlap: s30's takeoff (-955, 38, 224) is both east-lip x and pit-strip y; the pit strip wins (first match).
    expect(takeoffClass([-955, 38, 224])).toBe('pit strip')
    expect(takeoffClass([-1500, -300, 16])).toBe('other')
  })

  it('pooled 6v6 run (30 seeds, 3600 ticks, skill 0.6): finite, continuous, every exit and fall physical and classed', () => {
    const seeds = Array.from({ length: 30 }, (_, i) => i + 1)
    const { exits, falls, others, failures } = runPooled(seeds, 60 * 60)
    console.log(
      `void exits ${exits.length} / 30 seeds (logged, bar is 0 per 120 seeds, each classed)\n${exits.join('\n')}`,
    )
    console.log(
      `landed falls ${falls.length} / 30 seeds\n${falls.join('\n')}\nother-class falls (listed, not asserted): ${others.length}\n${others.join('\n')}`,
    )
    expect(failures).toEqual([])
  }, 300000)

  it('mutant on the pooled loop: a forced 500 u jump and a forced teleport below z -400 each turn the loop red (seed 1, 600 ticks)', () => {
    expect(runPooled([1], 600).failures).toEqual([])
    const jump = runPooled([1], 600, (g, t) => {
      const p = g.players.get(1)
      if (t === 300 && p?.alive) p.move.pos[0] = (p.move.pos[0] ?? 0) + 500
    })
    expect(jump.failures.some((f) => f.includes('jump'))).toBe(true)
    const tele = runPooled([1], 600, (g, t) => {
      const p = g.players.get(1)
      if (t === 400 && p?.alive) {
        p.move.pos[2] = -900
        p.move.onGround = true
      }
    })
    expect(tele.exits).toEqual([])
    expect(tele.failures.some((f) => f.includes('exit at'))).toBe(true)
  }, 120000)
})
