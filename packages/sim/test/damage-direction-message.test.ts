import { describe, expect, it } from 'vitest'
import { computeDamage } from '../src/damage'
import { Game, type GameEvent, type PlayerInput } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { weapon } from '../src/weapons'

// Row 1.41, verification batch: the Damage message payload semantics (player.cpp:7790-7815).
// - dmg_take accumulates per frame and is sent as ONE message with int() truncation
//   (basemonster.cpp:440-441 accumulates int(flDamage) per hit, player.cpp:1048 truncates first).
// - dmg_save is NEVER accumulated anywhere in gameplay code: the source message's armor byte is
//   always 0, so the replica's hit event correctly carries no armor-absorbed field.
// - The origin is the LAST inflictor's Center() of the frame (dmg_inflictor is overwritten per
//   hit, basemonster.cpp:436-439); the replica instead emits one event per hit, each with its own
//   attacker's Center. Recorded equivalence: the per-tick health delta is identical (health is
//   subtracted per hit in both), only the message granularity differs; the client art is [U].
// - Armor never protects against fall (player.cpp:1262 excludes DMG_FALL | DMG_DROWN), and the
//   depleted-pool path absorbs pool x (1/flBonus) = pool x 2 (player.cpp:1267-1272), not pool x 1.
const map = loadArena()
const usp = weapon('usp')
const aimAt = (g: Game, from: number, to: number): Pick<PlayerInput['cmd'], 'yaw' | 'pitch'> => {
  const s = g.players.get(from)
  const t = g.players.get(to)
  if (!s || !t) throw new Error('x')
  const e = g.eyePos(s)
  const dx = t.move.pos[0] - e[0]
  const dy = t.move.pos[1] - e[1]
  const dz = t.move.pos[2] + 40 - e[2]
  return {
    yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
    pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
  }
}

describe('damage message armor math (row 1.41, player.cpp:1262-1290 literal boundaries)', () => {
  // usp: armorRatio 0.5 (rig VERIFIED), so base 40 chest -> toHealth 20, loss 10, all exact.
  it('armor pool exactly equal to the loss takes the normal path: health 20, pool to 0', () => {
    const v = { armor: 10, helmet: false }
    const r = computeDamage(usp, 'chest', 0, v, 40, 1)
    expect(r.health).toBe(20)
    expect(r.armorLoss).toBe(10)
  })
  it('armor pool 1 under the loss depletes: health = dmg - 2 x pool (22), not dmg - pool (31)', () => {
    const v = { armor: 9, helmet: false }
    const r = computeDamage(usp, 'chest', 0, v, 40, 1)
    expect(r.health).toBe(22)
    expect(r.armorLoss).toBe(9)
  })
  it('armor pool 1 over the loss: health 20, 1 armor left over', () => {
    const v = { armor: 11, helmet: false }
    const r = computeDamage(usp, 'chest', 0, v, 40, 1)
    expect(r.health).toBe(20)
    expect(r.armorLoss).toBe(10)
  })
  it('int(flDamage) truncates after the hit-group multiplier (stomach 38.75 -> 38, issue #32)', () => {
    const v = { armor: 0, helmet: false }
    expect(computeDamage(usp, 'stomach', 0, v, 31, 1).health).toBe(38)
  })
  it('armor never applies to an unhelmeted head hit', () => {
    const v = { armor: 100, helmet: false }
    const r = computeDamage(usp, 'head', 0, v, 40, 1)
    expect(r.armorLoss).toBe(0)
    expect(r.health).toBe(160)
  })
})

describe('damage message payload on the wire (row 1.41)', () => {
  const mk = () => {
    const g = new Game(map, 5)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    const b = g.addPlayer(2, 'b', 'CT')
    const c = g.addPlayer(3, 'c', 'CT')
    g.step()
    a.move.pos = [-2300, -416, -64]
    b.move.pos = [-2360, -416, -64]
    c.move.pos = [-2240, -416, -64]
    a.health = 100000
    for (let i = 0; i < 80; i++) g.step()
    return { g, a, b, c }
  }
  const fire = (g: Game, id: number, at: number, i: number) => {
    const s = g.players.get(id)
    if (!s) throw new Error('x')
    s.input = { ...s.input, fire: i % 5 === 0, cmd: { ...s.input.cmd, ...aimAt(g, id, at) } }
  }

  it('a hit event carries the health taken exactly, and no armor-absorbed field (source dmg_save is always 0)', () => {
    const { g, a, b } = mk()
    a.armor = 100
    let hit: GameEvent | undefined
    for (let i = 0; i < 60 && !hit; i++) {
      const hp = a.health
      fire(g, 2, 1, i)
      for (const e of g.step())
        if (e.t === 'hit' && e.target === 1) {
          hit = e
          expect(e.dmg).toBe(hp - a.health)
        }
    }
    expect(hit).toBeDefined()
    expect('armor' in (hit as object)).toBe(false)
    expect(a.armor).toBeLessThan(100) // the pool absorbed, it is just not reported (source sends byte 0)
    expect(b.move.pos).toBeDefined()
  })

  it('two hits in one tick: one event per hit, each with its own attacker origin, sum = health lost', () => {
    const { g, a } = mk()
    a.armor = 0 // keep the sum arithmetic armor-free
    let tickEvents: GameEvent[] = []
    for (let i = 0; i < 400 && tickEvents.length < 2; i++) {
      const hp = a.health
      fire(g, 2, 1, i)
      fire(g, 3, 1, i)
      const evs = g.step().filter((e) => e.t === 'hit' && e.target === 1)
      if (evs.length >= 2) {
        tickEvents = evs
        const sum = evs.reduce((n, e) => n + (e.t === 'hit' ? e.dmg : 0), 0)
        expect(sum).toBe(hp - a.health)
      }
    }
    expect(tickEvents.length).toBeGreaterThanOrEqual(2)
    const froms = tickEvents.map((e) => (e.t === 'hit' ? (e.from as number[])[0] : 0))
    expect(Math.min(...froms)).toBeLessThan(-2300) // left attacker b at -2360
    expect(Math.max(...froms)).toBeGreaterThan(-2300) // right attacker c at -2240
  })

  it('a damaging fall bypasses armor and carries no direction origin (DMG_FALL excluded)', () => {
    const { g, a } = mk()
    a.armor = 100
    a.move.pos = [-2300, -416, -64 + 300]
    let fall: GameEvent | undefined
    for (let i = 0; i < 600 && !fall; i++) {
      for (const e of g.step()) if (e.t === 'fall') fall = e
    }
    expect(fall).toBeDefined()
    expect((fall as { dmg: number }).dmg).toBeGreaterThan(0)
    expect('from' in (fall as object)).toBe(false)
    expect(a.armor).toBe(100)
  })
})
