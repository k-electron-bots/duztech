import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { newAttack, attackStep } from '../src/botattack'
import { noticeAlways } from '../src/botnoticable'
import {
  IGNORE_ENEMIES_TICKS,
  PATH_GIVE_UP_TICKS,
  findNearbyHidingSpot,
  hideStalled,
  hideTick,
  isHiding,
  newHide,
  startHide,
} from '../src/botretreat'
import { Game, type Player } from '../src/game'
import { navFor } from '../src/nav'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'

// TryToRetreat (cs_bot_attack.cpp:185-215, cs_bot_statemachine.cpp:257-276). The arena has no hiding spots (row 1.192, known
// gap): production behavior with the empty list is the source's "no safe spots" branch. This file opts in to a test-only spot
// set by writing map.hidingSpots on its own loaded map; the seam is per file and off by default.
noticeAlways()
const map = loadArena()
const savedFlags = map.hidingSpotFlags
afterAll(() => {
  map.hidingSpotFlags = savedFlags
})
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

// Mid-travel re-engagement (cs_bot_update.cpp:355-405, cs_bot.cpp:725-742): while IgnoreEnemies runs the disposition is ignore and
// no attack starts; once it has elapsed (or arrival reset it to OPPORTUNITY_FIRE, cs_bot_hide.cpp:372) a visible threat makes Attack
// replace the Hide state (cs_bot_hide.cpp:452 OnExit). A knife bot hiding waits until the threat is within 250 (update.cpp:381-388).
describe('Attack replaces Hide once enemies are no longer ignored', () => {
  const saved = map.hidingSpots
  afterAll(() => {
    map.hidingSpots = saved
  })
  function hiding(ignoreTicks: number, knife = false, enemyDist = 600) {
    const { g, a, b } = setup()
    b.move.pos = [a.move.pos[0], a.move.pos[1] + enemyDist, a.move.pos[2]]
    map.hidingSpots = []
    const rng = new Rng(11)
    for (let i = 0; i < 40; i++) botThink(g, a, rng, prof)
    const m = botMemOf(a)
    if (!m?.wasEngaging) throw new Error('setup: bot is not engaged')
    if (knife) {
      a.guns = { 3: newGun('knife') }
      a.slot = 3
    }
    startHide(m.hide, [a.move.pos[0] + 800, a.move.pos[1], a.move.pos[2]], g.tick, rng, ignoreTicks)
    m.hide.until = g.tick + 1500
    for (let i = 0; i < 3; i++) {
      g.step()
      botThink(g, a, rng, prof)
    }
    return { m, g }
  }
  it('enemies ignored (timer running): the Hide state stays with an enemy in sight', () => {
    const { m } = hiding(1000)
    expect(m.hide.spot).not.toBeNull()
  })
  it('the ignore timer elapsed and an enemy is in sight: Attack replaces Hide', () => {
    const { m } = hiding(0)
    expect(m.hide.spot).toBeNull()
  })
  it('a knife bot that is hiding keeps hiding until the threat is within 250u', () => {
    expect(hiding(0, true, 600).m.hide.spot).not.toBeNull()
    expect(hiding(0, true, 200).m.hide.spot).toBeNull()
  })
  it('the Hide duration check waits for a reload to finish (cs_bot_hide.cpp:74-76)', () => {
    const { m, g } = hiding(1000)
    const a = [...g.players.values()][0] as Player
    m.hide.until = g.tick // duration out
    const gun = a.guns[a.slot]
    if (!gun) throw new Error('setup: no gun')
    gun.reloadDoneTick = g.tick + 500
    const rng = new Rng(3)
    botThink(g, a, rng, prof)
    expect(m.hide.spot).not.toBeNull()
    gun.reloadDoneTick = 0
    botThink(g, a, rng, prof)
    expect(m.hide.spot).toBeNull()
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

// Hide trip give-up (cs_bot_pathfind.cpp:1549-1566, cs_bot_hide.cpp:395-448, row 1.219): no new nav area for 5 s is PATH_FAILURE; Hide
// then re-picks a spot near the old one, or hides where it stands (REGAMEDLL_FIXES branch, :425-427).
describe('Hide trip progress and give-up', () => {
  it('entering a new node restarts the 5 s clock; 5 s without one is a stall; off-graph neither resets nor progresses', () => {
    expect(PATH_GIVE_UP_TICKS).toBe(500) // giveUpDuration 5 s at 100 Hz (cs_bot_pathfind.cpp:1549)
    const h = newHide()
    startHide(h, [0, 0, 0], 1000, constRng(0.5))
    expect(hideStalled(h, 7, 1000)).toBe(false)
    expect(hideStalled(h, 7, 1000 + PATH_GIVE_UP_TICKS)).toBe(false)
    expect(hideStalled(h, 7, 1000 + PATH_GIVE_UP_TICKS + 1)).toBe(true)
    expect(hideStalled(h, 8, 1000 + PATH_GIVE_UP_TICKS + 2)).toBe(false)
    expect(hideStalled(h, -1, 1000 + 2 * PATH_GIVE_UP_TICKS + 3)).toBe(true)
    expect(hideStalled(h, -1, 1000 + 2 * PATH_GIVE_UP_TICKS - 5)).toBe(false)
  })

  function stalled(spots: (a: Player) => Vec3[], flags?: number[], seed = 11) {
    const { g, a } = setup()
    const rng = new Rng(seed)
    botThink(g, a, rng, prof)
    const m = botMemOf(a)
    if (!m) throw new Error('no mem')
    const list = spots(a)
    map.hidingSpots = list
    map.hidingSpotFlags = flags ?? list.map(() => 1)
    const old = list[0] as Vec3
    startHide(m.hide, old, g.tick, rng)
    m.hide.until = g.tick + 1500
    g.step()
    // the clock is 5.1 s old in the bot's current node: PATH_FAILURE on the next tick
    m.hide.areaNode = navFor(map).nearest(a.move.pos, 96)
    m.hide.areaSince = g.tick - PATH_GIVE_UP_TICKS - 10
    botThink(g, a, rng, prof)
    return { m, a, old }
  }
  it('a stalled trip re-picks at random among free IN_COVER spots within 750u of the old spot (the old spot itself is a candidate)', () => {
    const picks = new Set<string>()
    for (let seed = 1; seed <= 80; seed++) {
      const { m, old } = stalled(
        (a) => [
          [a.move.pos[0] + 800, a.move.pos[1], a.move.pos[2] - 250],
          [a.move.pos[0] + 900, a.move.pos[1], a.move.pos[2] - 250],
          [a.move.pos[0] + 1000, a.move.pos[1], a.move.pos[2] - 250],
          [a.move.pos[0] + 1300, a.move.pos[1], a.move.pos[2] - 250], // 500u from the old spot: in range, but not cover
          [a.move.pos[0] + 1700, a.move.pos[1], a.move.pos[2] - 250], // 900u from the old spot: out of range
        ],
        [1, 1, 5, 2, 1],
        seed,
      )
      const s = m.hide.spot as Vec3
      picks.add(`${s[0] - old[0]}`)
    }
    // the old spot (0), +100 and +200 (flag 5 has IN_COVER); never the flag-2 spot (+500) or the out-of-range one (+900)
    expect([...picks].sort()).toEqual(['0', '100', '200'])
  })
  it('no free IN_COVER spot within 750u of the old one (the old spot occupied): the bot hides where it stands', () => {
    const { m, a } = stalled(
      (a) => [[a.move.pos[0] + 800, a.move.pos[1], a.move.pos[2] - 250]],
      [2],
      11,
    )
    expect(m.hide.spot).not.toBeNull()
    expect(
      Math.hypot(
        (m.hide.spot as Vec3)[0] - a.move.pos[0],
        (m.hide.spot as Vec3)[1] - a.move.pos[1],
      ),
    ).toBeLessThan(20)
  })
})

describe('FindNearbyHidingSpot (nav_area.cpp:3239-3290)', () => {
  const sp: Vec3[] = [
    [0, 0, 0],
    [100, 0, 0],
    [200, 0, 0],
    [300, 0, 0],
  ]
  const free = () => false
  it('a normal bot picks among IN_COVER spots; a sniper takes IDEAL_SNIPER first, then GOOD_SNIPER, then falls through to cover', () => {
    const last = (n: number) => n - 1
    expect(findNearbyHidingSpot(sp, [1, 2, 4, 5], [0, 0, 0], 750, free, false, last)).toEqual([
      300, 0, 0,
    ])
    expect(findNearbyHidingSpot(sp, [1, 2, 4, 5], [0, 0, 0], 750, free, true, last)).toEqual([
      300, 0, 0,
    ])
    expect(findNearbyHidingSpot(sp, [1, 2, 4, 1], [0, 0, 0], 750, free, true, last)).toEqual([
      200, 0, 0,
    ])
    expect(findNearbyHidingSpot(sp, [1, 2, 2, 1], [0, 0, 0], 750, free, true, last)).toEqual([
      200, 0, 0,
    ])
    expect(findNearbyHidingSpot(sp, [1, 2, 1, 1], [0, 0, 0], 750, free, true, last)).toEqual([
      100, 0, 0,
    ])
    expect(findNearbyHidingSpot(sp, [1, 1, 1, 1], [0, 0, 0], 750, free, true, last)).toEqual([
      300, 0, 0,
    ])
    expect(findNearbyHidingSpot(sp, [0, 0, 0, 0], [0, 0, 0], 750, free, false, last)).toBeNull()
  })
  it('range is strict > 750 on the 3D distance; an occupied spot is dropped', () => {
    const far: Vec3[] = [
      [750, 0, 0],
      [751, 0, 0],
    ]
    expect(findNearbyHidingSpot(far, [1, 1], [0, 0, 0], 750, free, false, (n) => n - 1)).toEqual([
      750, 0, 0,
    ])
    expect(
      findNearbyHidingSpot(
        far,
        [1, 1],
        [0, 0, 0],
        750,
        (s) => s[0] === 750,
        false,
        () => 0,
      ),
    ).toBeNull()
  })
})

// Someone in my hiding spot (cs_bot_hide.cpp:343-363): on the trip, a visible player (closest to the spot, not me, under 75u)
// makes Hide re-pick from that spot with a fresh duration of 30 to 60 s (Hide(area): duration -1, cs_bot_statemachine.cpp:120-178).
describe('Occupied hiding spot on the trip', () => {
  function trip(mateAhead: boolean, seed: number, mateOff = 10) {
    const { g, a } = setup()
    g.addPlayer(3, 'c', 'T', false)
    for (let i = 0; i < 5; i++) g.step()
    const rng = new Rng(seed)
    botThink(g, a, rng, prof)
    const m = botMemOf(a)
    if (!m) throw new Error('no mem')
    const s: Vec3 = [a.move.pos[0], a.move.pos[1] + 200, a.move.pos[2]] // ahead of the bot (yaw 90 faces +y)
    const alt: Vec3 = [a.move.pos[0] - 300, a.move.pos[1], a.move.pos[2] - 250]
    map.hidingSpots = [s, alt]
    map.hidingSpotFlags = [1, 1]
    const c = g.players.get(3) as Player
    c.move.pos = mateAhead ? [s[0] + mateOff, s[1], s[2]] : [s[0] + 10, s[1] - 400, s[2]] // behind: outside the view cone
    if (!mateAhead) c.move.pos = [a.move.pos[0], a.move.pos[1] - 60, a.move.pos[2]]
    startHide(m.hide, s, g.tick, rng)
    if (!mateAhead) m.hide.spot = [a.move.pos[0], a.move.pos[1] - 40, a.move.pos[2]] // spot sits behind the bot, mate on it
    m.hide.until = g.tick + 1500
    const before = m.hide.spot
    const untilBefore = m.hide.until
    botThink(g, a, rng, prof)
    return { m, g, alt, before, untilBefore }
  }
  it('a visible player on the spot: re-pick another spot and restart the hold clock at 30 to 60 s', () => {
    const { m, g, alt, before } = trip(true, 11)
    expect(m.hide.spot).toEqual(alt)
    expect(m.hide.spot).not.toEqual(before)
    expect(m.hide.until - g.tick).toBeGreaterThanOrEqual(3000 - 8)
    expect(m.hide.until - g.tick).toBeLessThanOrEqual(6000 + 8)
  })
  it('a visible player 75u or more from the spot is not in it: no re-pick', () => {
    const { m, before, untilBefore } = trip(true, 11, 80)
    expect(m.hide.spot).toEqual(before)
    expect(m.hide.until).toBe(untilBefore)
  })
  it('a player on the spot that the bot cannot see (behind it, outside the view cone): no re-pick', () => {
    const { m, before, untilBefore } = trip(false, 11)
    expect(m.hide.spot).toEqual(before)
    expect(m.hide.until).toBe(untilBefore)
  })
})
