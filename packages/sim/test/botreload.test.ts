import { describe, expect, it } from 'vitest'
import { botThink } from '../src/bot'
import {
  areaAt,
  findNearbyRetreatSpot,
  spotClosestToEnemy,
  hideToReloadWantsSpot,
  spotOccupied,
  type ReloadView,
  reloadDecision,
  shouldRearm,
} from '../src/botreload'
import { botMemOf } from '../src/bot'
import { noteSeen } from '../src/botwatch'
import { newAgent } from '../src/botnav'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { navFor } from '../src/nav'
import { parseOracleNav, strictlyInsideArea } from '../src/oraclenav'
import { readFileSync } from 'node:fs'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'
import { noticeAlways } from '../src/botnoticable'

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

// CCSBot::ReloadCheck (cs_bot_weapon.cpp:688-760) and the rearm check (cs_bot_update.cpp:545-552), [R] source-read.
const base: ReloadView = {
  enemiesRemaining: 1,
  reloading: false,
  clip: 12,
  clipMax: 30,
  isPistol: false,
  isAwp: false,
  pistolHasAmmo: true,
  skill: 0.4,
  attacking: false,
  sinceSawEnemy: 301,
}

describe('reloadDecision (source rules)', () => {
  it('reloads a clip at or below 60% (18 of 30) once no enemy was seen for more than 3 s (300 ticks)', () => {
    expect(reloadDecision({ ...base, clip: 18, sinceSawEnemy: 301 })).toBe('reload')
    expect(reloadDecision({ ...base, clip: 19, sinceSawEnemy: 301 })).toBe('none') // 63%
    expect(reloadDecision({ ...base, clip: 60, clipMax: 100, sinceSawEnemy: 301 })).toBe('reload') // exactly 60%
    expect(reloadDecision({ ...base, clip: 61, clipMax: 100, sinceSawEnemy: 301 })).toBe('none') // 61%
    expect(reloadDecision({ ...base, clip: 12, sinceSawEnemy: 300 })).toBe('none') // strictly more than 3 s
    expect(reloadDecision({ ...base, clip: 12, sinceSawEnemy: 301 })).toBe('reload')
    expect(reloadDecision({ ...base, clip: 12, sinceSawEnemy: 299 })).toBe('none')
  })
  it('does not top up in a fight: skill exactly 0.5 still reloads, 0.51 does not', () => {
    const fight = { ...base, clip: 12, attacking: true, sinceSawEnemy: 301 }
    expect(reloadDecision({ ...fight, skill: 0.5 })).toBe('reload')
    expect(reloadDecision({ ...fight, skill: 0.51 })).toBe('none')
  })
  it('never reloads with no enemies left, or while already reloading', () => {
    expect(reloadDecision({ ...base, enemiesRemaining: 0 })).toBe('none')
    expect(reloadDecision({ ...base, clip: 0, enemiesRemaining: 0 })).toBe('none')
    expect(reloadDecision({ ...base, reloading: true })).toBe('none')
  })
  it('an empty clip reloads at any time for a low-skill bot, with the enemy in view', () => {
    expect(reloadDecision({ ...base, clip: 0, sinceSawEnemy: 0, attacking: true })).toBe('reload')
    expect(
      reloadDecision({ ...base, clip: 0, skill: 0.5, sinceSawEnemy: 0, attacking: true }),
    ).toBe('reload') // > 0.5 is strict
  })
  it('a skill above 0.5 swaps to the pistol on an empty clip in a fight, and does not top up in a fight', () => {
    const hi = { ...base, skill: 0.6, attacking: true }
    expect(reloadDecision({ ...hi, clip: 0 })).toBe('pistol')
    expect(reloadDecision({ ...hi, clip: 0, isPistol: true })).toBe('reload')
    expect(reloadDecision({ ...hi, clip: 0, pistolHasAmmo: false })).toBe('reload')
    expect(reloadDecision(hi)).toBe('none')
    expect(reloadDecision({ ...hi, attacking: false })).toBe('reload')
  })
  it('the AWP is only reloaded when completely empty', () => {
    expect(reloadDecision({ ...base, isAwp: true, clip: 3, clipMax: 10 })).toBe('none')
    expect(reloadDecision({ ...base, isAwp: true, clip: 0, clipMax: 10 })).toBe('reload')
  })
})

describe('shouldRearm', () => {
  it('needs the pistol out, no reload, primary ammo, and more than 5 s unseen', () => {
    expect(shouldRearm(true, false, true, 501)).toBe(true)
    expect(shouldRearm(true, false, true, 500)).toBe(false)
    expect(shouldRearm(false, false, true, 501)).toBe(false)
    expect(shouldRearm(true, true, true, 501)).toBe(false)
    expect(shouldRearm(true, false, false, 501)).toBe(false)
  })
})

describe('hideToReloadWantsSpot (ReloadCheck hide tail, cs_bot_weapon.cpp:738-757)', () => {
  const roller = (v: number) => {
    let n = 0
    return {
      calls: () => n,
      roll: () => {
        n++
        return v
      },
    }
  }
  it('no nearby enemies: the roll is never drawn', () => {
    const r = roller(0)
    expect(hideToReloadWantsSpot(0, 1, 0, r.roll)).toBe(false)
    expect(r.calls()).toBe(0)
  })
  it('hideChance = 25 + 100 x skill is a strict roll', () => {
    expect(hideToReloadWantsSpot(1, 0.5, 0, () => 0.7499)).toBe(true)
    expect(hideToReloadWantsSpot(1, 0.5, 0, () => 0.75)).toBe(false)
  })
  it('a skill of 0.75 always rolls under 100', () => {
    expect(hideToReloadWantsSpot(2, 0.75, 0, () => 0.9999)).toBe(true)
  })
  it('the spot search needs a sighting within 5 s, but the roll is drawn either way', () => {
    const inTime = roller(0)
    expect(hideToReloadWantsSpot(1, 0.5, 499, inTime.roll)).toBe(true)
    const late = roller(0)
    expect(hideToReloadWantsSpot(1, 0.5, 500, late.roll)).toBe(false)
    expect(late.calls()).toBe(1)
  })
})

describe('findNearbyRetreatSpot (cs_bot.cpp:874-890, cs_bot.h:1485-1530)', () => {
  const no = () => false
  it('no spot within 1000 u: null, and the pick is never drawn; exactly 1000 u is in range', () => {
    let picks = 0
    const pick = () => {
      picks++
      return 0
    }
    expect(findNearbyRetreatSpot([[1001, 0, 0]], [0, 0, 0], no, no, no, pick)).toBeNull()
    expect(picks).toBe(0)
    expect(findNearbyRetreatSpot([[1000, 0, 0]], [0, 0, 0], no, no, no, pick)).toEqual([1000, 0, 0])
    expect(picks).toBe(1)
  })
  it('occupied and enemy-visible spots are skipped, and the pick indexes the survivors', () => {
    const spots: Vec3[] = [
      [10, 0, 0],
      [20, 0, 0],
      [30, 0, 0],
    ]
    expect(
      findNearbyRetreatSpot(
        spots,
        [0, 0, 0],
        (p) => p[0] === 10,
        (p) => p[0] === 20,
        () => false,
        (n) => n - 1,
      ),
    ).toEqual([30, 0, 0])
    // pick 0 lands on the first survivor, not the first spot: removing the occupied filter changes the result
    expect(
      findNearbyRetreatSpot(
        spots,
        [0, 0, 0],
        (p) => p[0] === 10,
        () => false,
        () => false,
        () => 0,
      ),
    ).toEqual([20, 0, 0])
  })
  it('the visibility probe is the spot at +36 z (HalfHumanHeight)', () => {
    expect(
      findNearbyRetreatSpot(
        [[10, 0, 0]],
        [0, 0, 0],
        no,
        (p) => p[2] === 36,
        () => false,
        () => 0,
      ),
    ).toBeNull()
    expect(
      findNearbyRetreatSpot(
        [[10, 0, 0]],
        [0, 0, 0],
        no,
        (p) => p[2] !== 36,
        () => false,
        () => 0,
      ),
    ).toEqual([10, 0, 0])
  })
  it('third filter (cs_bot.h:1521-1523): a spot whose closest player is an enemy is dropped; the pick indexes the survivors', () => {
    const spots: Vec3[] = [
      [10, 0, 0],
      [20, 0, 0],
      [30, 0, 0],
    ]
    expect(
      findNearbyRetreatSpot(
        spots,
        [0, 0, 0],
        no,
        no,
        (p) => p[0] === 10,
        () => 0,
      ),
    ).toEqual([20, 0, 0])
    expect(
      findNearbyRetreatSpot(
        [[10, 0, 0]],
        [0, 0, 0],
        no,
        no,
        () => true,
        () => 0,
      ),
    ).toBeNull()
  })
})

describe('spotOccupied (IsSpotOccupied, nav_area.cpp:3125-3137)', () => {
  it('occupied only when the closest living player is not the bot and is strictly within 75 u', () => {
    const bot = { pos: [10, 0, 0] as Vec3, isSelf: true }
    // closest is the bot itself: not occupied, even with another player within 75 u
    expect(spotOccupied([bot, { pos: [50, 0, 0], isSelf: false }], [0, 0, 0])).toBe(false)
    // another player closest at 74.99 u: occupied; at exactly 75 u: not (strict <)
    expect(spotOccupied([{ pos: [74.99, 0, 0], isSelf: false }], [0, 0, 0])).toBe(true)
    expect(spotOccupied([{ pos: [75, 0, 0], isSelf: false }], [0, 0, 0])).toBe(false)
    // a farther bot does not shield a nearer player
    expect(
      spotOccupied(
        [
          { pos: [200, 0, 0], isSelf: true },
          { pos: [30, 0, 0], isSelf: false },
        ],
        [0, 0, 0],
      ),
    ).toBe(true)
    // no players: not occupied
    expect(spotOccupied([], [0, 0, 0])).toBe(false)
  })
})

describe('hide-to-reload retreat wiring (ReloadCheck tail, cs_bot_weapon.cpp:738-757)', () => {
  it('the hideChance roll is drawn when a reload starts with a recently-seen enemy nearby, not otherwise', () => {
    const draws = (stamp: boolean) => {
      const { g, a, b, prof, rifle, rng } = make(0.4)
      hide(b, a)
      rifle.ammo = 12
      g.tick = 1000
      botThink(g, a, rng, prof) // creates the bot mem
      expect(a.input.reload).toBe(true)
      const m = botMemOf(a)
      if (!m) throw new Error('no bot mem')
      if (stamp) noteSeen(m.watch, b.id, true, g.tick)
      const fresh = newGun('m4a1')
      fresh.reserve = 60
      fresh.ammo = 12
      a.guns[1] = fresh
      g.tick = 1001
      let n = 0
      const counting = {
        next: () => {
          n++
          return rng.next()
        },
        range(lo: number, hi: number) {
          return lo + (hi - lo) * this.next()
        },
      } as Rng
      botThink(g, a, counting, prof)
      expect(a.input.reload).toBe(true)
      return n
    }
    expect(draws(true)).toBe(draws(false) + 1)
  })

  it('the hide search runs only past the skill roll and the 5 s gate (draw counts)', () => {
    const draws = (skill: number, sinceSaw: number) => {
      const { g, a, b, prof, rifle, rng } = make(skill)
      hide(b, a)
      rifle.ammo = 12
      g.tick = 1000
      botThink(g, a, rng, prof) // creates the bot mem
      const m = botMemOf(a)
      if (!m) throw new Error('no bot mem')
      noteSeen(m.watch, b.id, true, g.tick)
      const fresh = newGun('m4a1')
      fresh.reserve = 60
      fresh.ammo = 12
      a.guns[1] = fresh
      m.lastEngaged = 1001 - sinceSaw
      const spots = g.map.hidingSpots
      // A spot the enemy cannot see (platform edge blocks the ray): in range, not occupied, not visible.
      const spotAreas = g.map.hidingSpotAreas
      g.map.hidingSpots = [[a.move.pos[0], a.move.pos[1] + 100, a.move.pos[2] - 50]]
      // the synthetic spot belongs to the bot's own nav area (the start area is always in reach)
      g.map.hidingSpotAreas = [areaAt(g.map.navAreas, a.move.pos)?.id ?? -1]
      g.tick = 1001
      let n = 0
      const counting = {
        next: () => {
          n++
          return 0.3
        },
        range: (lo: number, hi: number) => lo + (hi - lo) * 0.3,
      } as Rng
      botThink(g, a, counting, prof)
      g.map.hidingSpots = spots
      g.map.hidingSpotAreas = spotAreas
      expect(a.input.reload).toBe(true)
      return n
    }
    // roll 30: passes hideChance 100 (skill 0.75), fails 25 (skill 0); the pick draw is the difference
    expect(draws(0.75, 499)).toBe(draws(0, 499) + 1)
    // the 5 s gate: a sighting 499 ticks ago reaches the search, 500 does not; the roll is drawn either way
    expect(draws(0.75, 499)).toBe(draws(0.75, 500) + 1)
  })
})

const map = loadArena()
function make(skill: number) {
  const g = new Game(map, 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.step()
  const a = g.players.get(1) as Player
  const b = g.players.get(2) as Player
  a.move.pos = [-1540.68, 35, 224.03]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  g.freezeUntilTick = 0
  g.phase = 'live'
  const prof = { skill, aggression: 0.5, reactionTime: 0.2, attackDelay: 0, legacy: false }
  const rifle = newGun('m4a1')
  rifle.reserve = 60
  a.guns[1] = rifle
  a.slot = 1
  return { g, a, b, prof, rifle, rng: new Rng(3) }
}
/** Put the enemy behind the bot (outside its view cone, so it is never seen). */
const hide = (b: Player, a: Player) => {
  b.move.pos = [a.move.pos[0], a.move.pos[1] - 400, a.move.pos[2]] as Vec3
}
/** Put the enemy 300 u ahead in clear view (the arena spot the other bot tests use). */
const show = (b: Player, a: Player) => {
  b.move.pos = [a.move.pos[0], a.move.pos[1] + 300, a.move.pos[2]] as Vec3
}

describe('bot reload through botThink', () => {
  it('a half-empty rifle is reloaded while no enemy is in sight', () => {
    const { g, a, b, prof, rifle, rng } = make(0.4)
    hide(b, a)
    rifle.ammo = 12
    g.tick = 1000
    botThink(g, a, rng, prof)
    expect(a.input.reload).toBe(true)
  })
  it('a rifle above 60% is left alone', () => {
    const { g, a, b, prof, rifle, rng } = make(0.4)
    hide(b, a)
    rifle.ammo = 20
    g.tick = 1000
    botThink(g, a, rng, prof)
    expect(a.input.reload).toBe(false)
  })
  it('nothing is reloaded when no enemy is left alive', () => {
    const { g, a, b, prof, rifle, rng } = make(0.4)
    hide(b, a)
    b.alive = false
    rifle.ammo = 12
    g.tick = 1000
    botThink(g, a, rng, prof)
    expect(a.input.reload).toBe(false)
  })
  it('an AWP with rounds left is not reloaded; an empty one is', () => {
    const { g, a, b, prof, rng } = make(0.4)
    hide(b, a)
    const awp = newGun('awp')
    awp.reserve = 30
    awp.ammo = 3
    a.guns[1] = awp
    g.tick = 1000
    botThink(g, a, rng, prof)
    expect(a.input.reload).toBe(false)
    awp.ammo = 0
    botThink(g, a, rng, prof)
    expect(a.input.reload).toBe(true)
  })
  it('a skill 0.6 bot with an empty rifle and the enemy in view switches to the pistol instead of reloading', () => {
    const { g, a, b, prof, rifle, rng } = make(0.6)
    show(b, a)
    rifle.ammo = 0
    g.tick = 1000
    botThink(g, a, rng, prof)
    expect(a.input.slot).toBe(2)
    expect(a.input.reload).toBe(false)
  })
  it('a skill 0.4 bot with an empty rifle and the enemy in view reloads', () => {
    const { g, a, b, prof, rifle, rng } = make(0.4)
    show(b, a)
    rifle.ammo = 0
    g.tick = 1000
    botThink(g, a, rng, prof)
    expect(a.input.reload).toBe(true)
  })
  it('stays on the pistol while the fight lasts, and rearms after 5 s without seeing an enemy', () => {
    const { g, a, b, prof, rifle, rng } = make(0.6)
    b.health = 1e6
    show(b, a)
    rifle.ammo = 0
    g.tick = 5000
    let slots: number[] = []
    for (let i = 0; i < 300; i++) {
      botThink(g, a, rng, prof)
      a.slot = (a.input.slot === 0 ? a.slot : (a.input.slot as 1 | 2 | 3)) as 1 | 2 | 3
      slots.push(a.slot)
      g.tick++
    }
    expect(new Set(slots)).toEqual(new Set([2])) // 3 s of fight on the pistol, never back to the empty rifle
    slots = []
    for (let i = 0; i < 700; i++) {
      b.move.pos = [a.move.pos[0], a.move.pos[1], a.move.pos[2] - 1000] as Vec3 // under the floor: never in sight
      botThink(g, a, rng, prof)
      a.slot = (a.input.slot === 0 ? a.slot : (a.input.slot as 1 | 2 | 3)) as 1 | 2 | 3
      slots.push(a.slot)
      g.tick++
    }
    // Unseen from loop index 0; the bot last saw b on the final fight tick, so rearm needs sinceSaw > 500.
    expect(slots[300]).toBe(2) // 3 s unseen: still on the pistol
    expect(slots[498]).toBe(2)
    const first = slots.findIndex((x) => x === 1)
    expect(first).toBeGreaterThanOrEqual(499)
    expect(first).toBeLessThanOrEqual(502) // 5 s (500 ticks) after the last sighting, give or take the sighting tick
    expect(slots[699]).toBe(1) // 7 s unseen: rearmed (rifle has reserve ammo)
  })
  it('a reloading bot with no enemy in view stands still', () => {
    const { g, a, b, prof, rifle, rng } = make(0.4)
    hide(b, a)
    rifle.ammo = 12
    rifle.reloadDoneTick = 2000
    g.tick = 1000
    botThink(g, a, rng, prof)
    expect([a.input.cmd.forward, a.input.cmd.side]).toEqual([0, 0])
  })
})

// Jump edges are our own layer [U] (bot.ts: the reference bot has none), so the reload hold below has no oracle counterpart for
// them. Found on the merged #556 x #543 tip: a bot standing on node 1622 started a reload one tick before a jump edge's press
// tick; the hold zeroed the press, the follower's tick counter kept running, and the bot ran off the lip with no jump (seed 1 id 6).
describe('a reload does not eat the press of a jump edge in flight', () => {
  // Anchored to oracle data, not node indices (judge: anchors from area ids; re-cuts renumber the graph).
  // Oracle area 24 (aim_duztec.nav, box (-1225,-225,-64)-(-1125,25,-64)) is the T-side rail strip: exactly one
  // graph node strictly inside it has a crouch-jump edge (duckAt 8, jumpAt 14) over the rail gap; that node is
  // FROM, the edge target is TO (it lands past the gap, strictly outside every area box), and WALK is a walked
  // neighbor still strictly inside area 24.
  const AREA_ID = 24
  const area = parseOracleNav(
    new Uint8Array(readFileSync(new URL('./fixtures/oracle/nav-hiding-spots/aim_duztec.nav', import.meta.url))),
  ).find((a) => a.id === AREA_ID)
  if (!area) throw new Error(`no oracle area ${AREA_ID}`)
  const anchors = (graph: { nodes: { pos: Vec3; edges: { to: number; jump: boolean; duckAt: number }[] }[] }) => {
    const inside = (i: number) => strictlyInsideArea(area, graph.nodes[i].pos)
    const FROM = graph.nodes.findIndex((n, i) => inside(i) && n.edges.some((e) => e.jump && e.duckAt === 8))
    if (FROM < 0) throw new Error('no crouch-jump node inside oracle area 24')
    const jumpEdge = graph.nodes[FROM].edges.find((e) => e.jump && e.duckAt === 8)
    const WALK = graph.nodes[FROM].edges.find((e) => !e.jump && inside(e.to))?.to
    if (!jumpEdge || WALK === undefined) throw new Error('area 24 anchor edges missing')
    return { FROM, TO: jumpEdge.to, WALK }
  }
  const setup = (jt: number, which: 'jump' | 'walk' = 'jump') => {
    const { g, a, b, prof, rifle, rng } = make(0.4)
    hide(b, a)
    const graph = navFor(map)
    const { FROM, TO, WALK } = anchors(graph)
    const to = which === 'jump' ? TO : WALK
    const n = graph.nodes[FROM] as {
      pos: Vec3
      edges: { to: number; jump?: boolean; jumpAt: number }[]
    }
    const e = n.edges.find((x) => x.to === to)
    if (which === 'jump') {
      expect(e?.jump).toBe(true)
      expect(e?.jumpAt).toBe(14)
    } else expect(e?.jump).toBe(false)
    a.move.pos = [...n.pos] as Vec3
    a.move.vel = [0, 0, 0]
    a.move.onGround = true
    g.tick = 999
    botThink(g, a, rng, prof) // creates the bot memory
    a.move.pos = [...n.pos] as Vec3
    a.move.vel = [0, 0, 0]
    a.move.onGround = true
    const mem = botMemOf(a)
    if (!mem) throw new Error('no bot memory')
    const roam = mem.roam
    roam.agent = newAgent(graph, a.move, to)
    roam.target = to
    roam.agent.f.path = [FROM, to]
    roam.agent.f.i = 1
    roam.agent.f.jt = jt
    roam.agent.ok = true
    g.tick = 1000
    rifle.ammo = 12
    return { g, a, prof, rifle, rng, f: roam.agent.f }
  }
  it('the reload starts one tick before jumpAt: the follower still presses jump at jumpAt', () => {
    const { g, a, prof, rifle, rng, f } = setup(13)
    rifle.reloadDoneTick = 2000 // reloading from this tick on
    botThink(g, a, rng, prof) // follower tick t=13
    expect(f.jt).toBe(14)
    expect(a.input.cmd.jump).toBe(false)
    botThink(g, a, rng, prof) // follower tick t=14 == jumpAt
    expect(f.jt).toBe(15)
    expect(a.input.cmd.jump).toBe(true)
    expect(a.input.cmd.forward).toBe(1)
  })
  it('a reload while walking a non-jump edge still zeroes the run (source hold intact; the exempt-all mutation turns this red)', () => {
    // The walked neighbor of FROM inside oracle area 24. Control: without a reload the follower drives forward.
    const ctl = setup(-1, 'walk')
    botThink(ctl.g, ctl.a, ctl.rng, ctl.prof)
    expect(ctl.a.input.cmd.forward).toBeGreaterThan(0)
    const { g, a, prof, rifle, rng } = setup(-1, 'walk')
    rifle.reloadDoneTick = 2000
    botThink(g, a, rng, prof)
    expect([a.input.cmd.forward, a.input.cmd.side, a.input.cmd.jump]).toEqual([0, 0, false])
  })
})

describe('spotClosestToEnemy (UTIL_GetClosestPlayer bot_util.cpp:290-319, cs_bot.h:1521-1523)', () => {
  const me = { pos: [0, 0, 0] as Vec3, isSelf: true, isEnemy: false }
  const mate = (x: number) => ({ pos: [x, 0, 0] as Vec3, isSelf: false, isEnemy: false })
  const foe = (x: number) => ({ pos: [x, 0, 0] as Vec3, isSelf: false, isEnemy: true })
  it('an enemy is the closest living player: dropped', () => {
    expect(spotClosestToEnemy([me, mate(500), foe(90)], [100, 0, 0])).toBe(true)
  })
  it('a teammate is the closest: kept, however near an enemy is second', () => {
    expect(spotClosestToEnemy([me, mate(95), foe(110)], [100, 0, 0])).toBe(false)
  })
  it('the bot itself counts: self closest keeps the spot (no self exclusion in the source), and self is not skipped for the enemy test', () => {
    expect(spotClosestToEnemy([me, foe(400)], [10, 0, 0])).toBe(false)
    expect(spotClosestToEnemy([me, foe(400)], [390, 0, 0])).toBe(true)
  })
  it('ties keep the first in the list (strict <), and distance is 3D', () => {
    expect(spotClosestToEnemy([mate(50), foe(150)], [100, 0, 0])).toBe(false)
    expect(spotClosestToEnemy([foe(50), mate(150)], [100, 0, 0])).toBe(true)
    expect(
      spotClosestToEnemy([{ pos: [0, 0, 90], isSelf: false, isEnemy: true }, mate(80)], [0, 0, 0]),
    ).toBe(false)
  })
  it('no living player at all: nobody owns the spot, it is kept', () => {
    expect(spotClosestToEnemy([], [100, 0, 0])).toBe(false)
  })
})
