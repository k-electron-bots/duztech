import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { newAttack, attackStep } from '../src/botattack'
import { noticeAlways } from '../src/botnoticable'
import { IGNORE_ENEMIES_TICKS, hideTick, isHiding, newHide, startHide } from '../src/botretreat'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'

// TryToRetreat (cs_bot_attack.cpp:185-215, cs_bot_statemachine.cpp:257-276). The arena has no hiding spots (row 1.192, known
// gap): production behavior with the empty list is the source's "no safe spots" branch. This file opts in to a test-only spot
// set by writing map.hidingSpots on its own loaded map; the seam is per file and off by default.
noticeAlways()
const map = loadArena()
const prof = { skill: 0.5, aggression: 0.5, reactionTime: 0.2, attackDelay: 0, legacy: false }
const constRng = (v: number) =>
  ({ next: () => v, range: (lo: number, hi: number) => lo + (hi - lo) * v }) as unknown as Rng

function setup() {
  const g = new Game(map, 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  for (let i = 0; i < 5; i++) g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  const a = g.players.get(1) as Player
  a.move.pos = [-1544, -1030, 224]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  const b = g.players.get(2) as Player
  b.move.pos = [a.move.pos[0], a.move.pos[1] + 600, a.move.pos[2]]
  b.move.yaw = -90
  return { g, a, b }
}
/**
 * A spot within 1000u that the production filter keeps (no enemy eye sees it at +36 z). The arena here is open, so the spot
 * sits below the floor, where the floor blocks the ray: a state-machine test, not a routing test.
 */
function hiddenSpot(g: Game, a: Player, b: Player): Vec3 {
  const eye = g.eyePos(b)
  const s: Vec3 = [a.move.pos[0] + 300, a.move.pos[1], a.move.pos[2] - 250]
  const t: Vec3 = [s[0], s[1], s[2] + 36]
  const d = Math.hypot(t[0] - eye[0], t[1] - eye[1], t[2] - eye[2])
  const dir: Vec3 = [(t[0] - eye[0]) / d, (t[1] - eye[1]) / d, (t[2] - eye[2]) / d]
  if (map.world.raycast(eye, dir, d) >= d) throw new Error('setup: the test spot is visible')
  return s
}
/** Engage, then make the bot pinned down (its pin time elapsed) so the next think runs the retreat check. */
function pinned(g: Game, a: Player) {
  const rng = new Rng(11)
  for (let i = 0; i < 40; i++) botThink(g, a, rng, prof)
  const m = botMemOf(a)
  if (!m?.wasEngaging) throw new Error('setup: bot is not engaged')
  m.attack.pinnedAt = 1
  m.attack.retreatUntil = 0
  return { m, rng }
}

describe('TryToRetreat in the attack state', () => {
  const saved = map.hidingSpots
  afterAll(() => {
    map.hidingSpots = saved
  })
  beforeAll(() => {
    map.hidingSpots = []
  })

  it('empty spot list (production): the check restarts the retreat timer, finds no spot, and the attack goes on untouched', () => {
    map.hidingSpots = []
    const { g, a } = setup()
    const { m, rng } = pinned(g, a)
    const lastBefore = m.attack.lastTick
    g.step()
    botThink(g, a, rng, prof)
    expect(m.attack.retreatUntil).toBeGreaterThan(g.tick + 299)
    expect(m.hide.spot).toBeNull()
    expect(m.hide.ignoreUntil).toBe(0)
    expect(m.attack.lastTick).toBe(g.tick)
    expect(g.tick).toBeGreaterThan(lastBefore)
  })

  it('a found spot starts the Hide state: enemies ignored for 10 s, the attack state is left, a crouch-hold is dropped', () => {
    const { g, a, b } = setup()
    map.hidingSpots = [hiddenSpot(g, a, b)]
    const { m, rng } = pinned(g, a)
    m.attack.crouchHold = true
    const before = m.attack.lastTick
    g.step()
    botThink(g, a, rng, prof)
    expect(m.hide.spot).not.toBeNull()
    expect(m.hide.ignoreUntil).toBeGreaterThanOrEqual(g.tick + IGNORE_ENEMIES_TICKS - 1)
    expect(m.attack.crouchHold).toBe(false)
    const frozen = m.attack.lastTick
    expect(frozen).toBeGreaterThanOrEqual(before)
    // Silence: while IgnoreEnemies runs no attack tick runs, so the attack state's clock stands still.
    for (let i = 0; i < 60; i++) {
      g.step()
      botThink(g, a, rng, prof)
    }
    expect(m.attack.lastTick).toBe(frozen)
    map.hidingSpots = []
  })

  it('no backward push: with the retreat timer running and a non-dodging bot, the attack command never goes backward', () => {
    const at = newAttack()
    const rng = constRng(0.9)
    let back = 0
    let running = 0
    for (let t = 0; t < 2000; t++) {
      const r = attackStep(at, rng, t, 450, 0.3, false, true, true, {
        outnumbered: false,
        aggression: 1,
      })
      at.dodges = false
      if (t < at.retreatUntil) {
        running++
        if (r.forward === -1) back++
      }
    }
    expect(running).toBeGreaterThan(500)
    expect(back).toBe(0)
  })

  it('Hide hold: 3 to 15 s from entry, counted in ticks; the state ends at its duration', () => {
    const h = newHide()
    startHide(h, [0, 0, 0], 1000, constRng(0))
    expect(h.until).toBe(1000 + 300)
    expect(isHiding(h, 1299)).toBe(true)
    expect(isHiding(h, 1300)).toBe(false)
    startHide(h, [0, 0, 0], 1000, constRng(0.9999))
    expect(h.until).toBe(1000 + 1500)
    expect(h.ignoreUntil).toBe(1000 + IGNORE_ENEMIES_TICKS)
  })

  it('arrival within 20u ends the ignoring; within 200u the bot crouches', () => {
    const h = newHide()
    startHide(h, [100, 0, 0], 0, constRng(0.5))
    expect(hideTick(h, [-200, 0, 0])).toEqual({ atSpot: false, crouch: false })
    expect(h.ignoreUntil).toBeGreaterThan(0)
    expect(hideTick(h, [-90, 0, 0])).toEqual({ atSpot: false, crouch: true })
    expect(hideTick(h, [90, 0, 0])).toEqual({ atSpot: true, crouch: true })
    expect(h.ignoreUntil).toBe(0)
  })
})

// Ambush hide (cs_bot_attack.cpp:387-415, row 1.215): after losing the enemy, a 33.3% roll, then FindNearbyRetreatSpot(200). On
// a spot: IgnoreEnemies 1 s, StandUp, Hide(spot, 3-15 s). With no spot only the check flag is set: the bot does not hold.
describe('ambush hide after losing the enemy', () => {
  const saved = map.hidingSpots
  afterAll(() => {
    map.hidingSpots = saved
  })
  /** Engage, then take the enemy out of sight and think a few ticks; reports the state the bot ended in. */
  function lose(seed: number, spots: (g: Game, a: Player, b: Player) => Vec3[]) {
    const { g, a, b } = setup()
    map.hidingSpots = spots(g, a, b)
    const rng = new Rng(seed)
    for (let i = 0; i < 40; i++) botThink(g, a, rng, prof)
    const m = botMemOf(a)
    if (!m?.wasEngaging) throw new Error('setup: bot is not engaged')
    b.move.pos = [-2900, 900, 224]
    const t0 = g.tick
    for (let i = 0; i < 8; i++) {
      g.step()
      botThink(g, a, rng, prof)
    }
    return { m, t0, g }
  }
  // within 200u of the bot; the enemy is moved far away before the check, so no enemy eye sees the spot
  const near = (_g: Game, a: Player): Vec3[] => [
    [a.move.pos[0] + 100, a.move.pos[1], a.move.pos[2] - 100],
  ]
  const far = (_g: Game, a: Player): Vec3[] => [
    [a.move.pos[0] + 100, a.move.pos[1], a.move.pos[2] - 400],
  ] // 412u: outside 200

  it('no spot within 200u (empty list, or only a far spot): the bot never holds in ambush', () => {
    for (const spots of [() => [] as Vec3[], far]) {
      let holds = 0
      for (let s = 1; s <= 60; s++) {
        const { m } = lose(s, spots)
        if (m.attack.ambushUntil > 0 || m.hide.spot !== null) holds++
      }
      expect(holds).toBe(0)
    }
  })

  it('a spot within 200u: about a third of the losses start a Hide, IgnoreEnemies 1 s, hold 3 to 15 s', () => {
    let hides = 0
    const trials = 90
    for (let s = 1; s <= trials; s++) {
      const { m, t0 } = lose(s, near)
      if (m.hide.spot === null) continue
      hides++
      expect(m.hide.ignoreUntil).toBeLessThanOrEqual(t0 + 8 + 100)
      expect(m.hide.ignoreUntil).toBeGreaterThan(t0)
      expect(m.hide.until - t0).toBeGreaterThanOrEqual(300 - 8)
      expect(m.hide.until - t0).toBeLessThanOrEqual(1500 + 8)
    }
    expect(hides / trials).toBeGreaterThan(0.2)
    expect(hides / trials).toBeLessThan(0.47)
  })
})
