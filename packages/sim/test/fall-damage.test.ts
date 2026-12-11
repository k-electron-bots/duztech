import { describe, expect, it } from 'vitest'
import { FALL_DAMAGE_SCALE, FALL_SAFE_VELOCITY } from '../src/constants'
import { fallDamage } from '../src/damage'
import { Game, type GameEvent, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer } from '../src/movement'

// Differential check against the reference-server rig profile in issue #21 (drop height -> damage).
// Measured damage values are the oracle; fall velocity is integrated per tick on the real arena floor.
const bsp = loadArena().bsp
const FLOOR = -64
const idle = { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: 180, pitch: 0 }

function dropVelocity(height: number, x = -2300): number {
  const m = newPlayerMove([x, -416, FLOOR + height])
  for (let i = 0; i < 600; i++) {
    stepPlayer(bsp, m, idle, 250)
    if (m.landed > 0) return m.landed
  }
  throw new Error(`no landing from ${height}`)
}

describe('fall damage formula', () => {
  it('is zero at and under the 500 u/s safe threshold', () => {
    expect(fallDamage(0)).toBe(0)
    expect(fallDamage(400)).toBe(0)
    expect(fallDamage(500)).toBe(0)
    expect(fallDamage(500.01)).toBeGreaterThan(0)
  })
  it('matches the worked example (v=800 -> 300 x 100/600 x 1.25 = 62.5)', () => {
    expect(fallDamage(800)).toBeCloseTo(62.5, 6)
    expect(FALL_DAMAGE_SCALE).toBeCloseTo(0.208333, 5)
    expect(FALL_SAFE_VELOCITY).toBe(500)
  })
})

describe('landing fall velocity (integrated per tick) vs rig profile', () => {
  const profile: [number, number][] = [
    [100, 0], // fv ~400: no event
    [159, 0], // threshold edge
    [200, 12.49],
    [319, 44.16],
    [449, 70.83],
    [700, 115.83],
  ]
  for (const [h, measured] of profile) {
    it(`drop ${h}u -> ${measured} hp (within 0.05)`, () => {
      expect(Math.abs(fallDamage(dropVelocity(h)) - measured)).toBeLessThan(0.05)
    })
  }
  it('fall velocity runs under the closed-form free-fall value (frame quantization)', () => {
    for (const h of [200, 449, 700]) {
      const closed = Math.sqrt(2 * 800 * h)
      const v = dropVelocity(h)
      expect(v).toBeLessThan(closed)
      expect(v).toBeGreaterThan(closed * 0.985)
    }
  })
  it('landing on a different floor height follows the same rule (stairs level)', () => {
    // same fall distance from the same height above any walkable floor gives the same velocity
    expect(dropVelocity(200, -2300)).toBeCloseTo(dropVelocity(200, -2250), 6)
  })
  it('landed is 0 on every step that is not a landing', () => {
    const m = newPlayerMove([-2300, -416, FLOOR + 200])
    let landings = 0
    for (let i = 0; i < 300; i++) {
      stepPlayer(bsp, m, idle, 250)
      if (m.landed > 0) landings++
    }
    expect(landings).toBe(1)
  })
})

describe('fall damage ladder (rig row 1.160, binary-verified)', () => {
  // Rig (builder row 1.160): dmg = (fallvel - 500) x 0.208333 stays FLOAT on the event (the Ham hook
  // reads it pre-truncation); HEALTH takes trunc(dmg); no cap; armor bypassed; always applied (stock
  // has no mp_falldamage). A sub-1hp fall (fv 504 -> 0.83 float) still fires TakeDamage at 0 health.
  // Drop heights are in-sim measurements that land at exactly the ladder velocities (fall velocity
  // quantizes to 8 u/s: one gravity tick).
  function dropAt(height: number, health = 100) {
    const g = new Game(loadArena(), 3)
    g.awaitingStart = false
    const a = g.addPlayer(1, 't1', 'T')
    g.addPlayer(2, 'c1', 'CT')
    g.startRound()
    while (g.phase === 'freeze') g.step()
    a.health = health
    a.move = newPlayerMove([-2300, -416, FLOOR + height])
    const ev: GameEvent[] = []
    // Stop right after the landing: in a 1v1 a lethal fall ends the round and the respawn would
    // reset health to 100 before the assertions read it.
    for (let i = 0; i < 600 && !ev.some((e) => e.t === 'fall'); i++) ev.push(...g.step())
    for (let i = 0; i < 3; i++) ev.push(...g.step())
    return { a, ev }
  }
  const ladder: [number, number, number][] = [
    // [drop height u, exact landing fv, health after from 100]
    [162, 504, 100], // float 0.83 -> trunc 0, event still fires
    [259, 640, 71], // float 29.17 -> 29
    [461, 856, 26], // float 74.17 -> 74
    [856, 1168, 0], // float 139.17 -> 139: lethal from full health (no cap)
  ]
  for (const [h, fv, hp] of ladder) {
    it(`drop ${h}u lands at fv ${fv}: health ${hp}, float damage on the event, armor untouched`, () => {
      const { a, ev } = dropAt(h)
      const falls = ev.filter((e) => e.t === 'fall')
      expect(falls).toHaveLength(1)
      expect(falls[0]).toMatchObject({ velocity: fv })
      expect((falls[0] as { dmg: number }).dmg).toBeCloseTo((fv - 500) * FALL_DAMAGE_SCALE, 4)
      expect(a.health).toBe(hp)
      expect(a.armor).toBe(100)
      if (hp === 0) {
        expect(a.alive).toBe(false)
        expect(ev.find((e) => e.t === 'kill')).toMatchObject({
          killer: 1,
          victim: 1,
          weapon: 'fall',
        })
      } else expect(a.alive).toBe(true)
    })
  }

  // Reviewer MUST pins (#128): mutants on land() - killed at <= 1, killed at < 0, and a min(100, dmg) cap.
  it('fv 640 against 30 hp leaves exactly 1 hp, alive (trunc 29; the float would leave 0.83)', () => {
    const { a, ev } = dropAt(259, 30)
    expect(ev.filter((e) => e.t === 'fall')).toHaveLength(1)
    expect(a.health).toBe(1)
    expect(a.alive).toBe(true)
    expect(ev.some((e) => e.t === 'kill')).toBe(false)
  })
  it('fv 640 against 29 hp dies at exactly 0 (the kill check is <= 0, not < 0)', () => {
    const { a, ev } = dropAt(259, 29)
    expect(a.health).toBe(0)
    expect(a.alive).toBe(false)
    expect(ev.find((e) => e.t === 'kill')).toMatchObject({ killer: 1, victim: 1, weapon: 'fall' })
  })
  it('fv 1168 against 200 hp leaves 61 (no cap: a min(100, dmg) cap would leave 100)', () => {
    const { a } = dropAt(856, 200)
    expect(a.health).toBe(61)
    expect(a.alive).toBe(true)
  })
})

describe('fall damage in the game loop', () => {
  const FLOOR_Z = -64
  function drop(height: number, setup?: (p: Player) => void) {
    const g = new Game(loadArena(), 3)
    g.awaitingStart = false
    const a = g.addPlayer(1, 't1', 'T')
    g.addPlayer(2, 'c1', 'CT')
    g.startRound()
    while (g.phase === 'freeze') g.step()
    a.move = newPlayerMove([-2300, -416, FLOOR_Z + height])
    setup?.(a)
    const ev: GameEvent[] = []
    for (let i = 0; i < 300; i++) ev.push(...g.step())
    return { g, a, ev }
  }
  it('a 200u drop costs 12 hp (float 12.49 truncated to health, row 1.160), no attacker, armor untouched', () => {
    const { a, ev } = drop(200)
    const falls = ev.filter((e) => e.t === 'fall')
    expect(falls).toHaveLength(1)
    expect((falls[0] as { dmg: number }).dmg).toBeCloseTo(12.49, 1) // the float rides the event
    expect(a.health).toBe(88)
    expect(a.armor).toBe(100)
    expect(ev.some((e) => e.t === 'hit')).toBe(false)
    expect(a.alive).toBe(true)
  })
  it('a 100u drop and the 159u threshold edge cost nothing and emit no event', () => {
    for (const h of [100, 159]) {
      const { a, ev } = drop(h)
      expect(a.health).toBe(100)
      expect(ev.some((e) => e.t === 'fall')).toBe(false)
    }
  })
  it('a 449u drop costs 70 hp (float 70.83, row 1.160); a 700u drop kills a 100 hp player (deaths +1, frags unchanged)', () => {
    expect(drop(449).a.health).toBe(30) // float 70.83 truncates to 70 hp taken (row 1.160)
    const { a, ev } = drop(700)
    expect(a.alive).toBe(false)
    expect(a.health).toBe(0)
    expect(a.deaths).toBe(1)
    expect(a.kills).toBe(0)
    expect(ev.filter((e) => e.t === 'kill')).toEqual([
      { t: 'kill', killer: 1, victim: 1, weapon: 'fall', headshot: false },
    ])
  })
  it('damage applies once per landing, not while standing', () => {
    const { ev } = drop(200)
    expect(ev.filter((e) => e.t === 'fall')).toHaveLength(1)
  })

  it('a hold tick after the landing tick does not apply the damage twice (review regression)', () => {
    const g = new Game(loadArena(), 3)
    g.awaitingStart = false
    const a = g.addPlayer(1, 't1', 'T')
    g.addPlayer(2, 'c1', 'CT')
    g.startRound()
    while (g.phase === 'freeze') g.step()
    a.move = newPlayerMove([-2300, -416, FLOOR_Z + 449])
    const ev: GameEvent[] = []
    for (let i = 0; i < 300 && !ev.some((e) => e.t === 'fall'); i++) ev.push(...g.step())
    expect(ev.filter((e) => e.t === 'fall')).toHaveLength(1)
    const hp = a.health
    a.input.hold = true
    for (let i = 0; i < 20; i++) ev.push(...g.step())
    expect(ev.filter((e) => e.t === 'fall')).toHaveLength(1)
    expect(a.health).toBe(hp)
  })

  it('a lethal fall in a 1v1 eliminates the faller and ends the round for the other team', () => {
    const g = new Game(loadArena(), 3)
    g.awaitingStart = false
    const a = g.addPlayer(1, 't1', 'T')
    const b = g.addPlayer(2, 'c1', 'CT')
    g.startRound()
    while (g.phase === 'freeze') g.step()
    a.move = newPlayerMove([-2300, -416, FLOOR_Z + 700])
    const ev: GameEvent[] = []
    for (let i = 0; i < 300 && g.phase === 'live'; i++) ev.push(...g.step())
    expect(a.alive).toBe(false)
    expect(b.alive).toBe(true)
    expect(g.phase).toBe('dwell')
    expect(ev.find((e) => e.t === 'roundEnd')).toMatchObject({ winner: 'CT' })
    expect(g.score.CT).toBe(1)
    expect(b.kills).toBe(0)
  })

  it('a new round resets fall state: no carried fall velocity or landing flag', () => {
    const { g, a } = drop(449)
    a.move.fallVelocity = 900
    a.move.landed = 900
    g.startRound()
    for (const p of g.players.values()) {
      expect(p.move.fallVelocity).toBe(0)
      expect(p.move.landed).toBe(0)
    }
  })

  it('a ducking landing is damaged once; ducking in the air lifts the feet 18u, so the drop is 18u longer', () => {
    const duck = drop(449, (p) => {
      p.input.cmd = { ...p.input.cmd, duck: true }
    })
    expect(duck.ev.filter((e) => e.t === 'fall')).toHaveLength(1)
    const dmg = 100 - duck.a.health
    expect(Math.abs(dmg - fallDamage(dropVelocity(449 + 18)))).toBeLessThan(0.5)
    expect(dmg).toBeGreaterThan(70.83)
  })
})
