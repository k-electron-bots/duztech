import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { Game, type Player, type TeamId } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import { noticeAlways } from '../src/botnoticable'

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

// The anti-pile hold (bot.ts [U], B4c jam investigation): an engaged bot pushing the attack range band holds
// while a teammate at its shoulder is nearer the enemy, instead of grinding into the pile.
const prof = { skill: 0.6, aggression: 1, reactionTime: 0.2, attackDelay: 0, legacy: false }

/** Bot a at the plateau spot facing +y, a visible enemy 600u ahead, and an optional teammate offset from a. */
function pile(
  mate: [number, number] | null,
  opts: { mateZ?: number; mateTeam?: TeamId; wall?: boolean; hideMate?: boolean } = {},
) {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'T', true)
  g.addPlayer(3, 'e', 'CT', false)
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  const a = g.players.get(1) as Player
  a.move.pos = [-1544, -1030, 224]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  const gun = newGun('m4a1')
  gun.reserve = 90
  a.guns[1] = gun
  a.slot = 1
  const b = g.players.get(2) as Player
  b.move.pos = [-1544 + (mate?.[0] ?? 5000), -1030 + (mate?.[1] ?? 0), 224 + (opts.mateZ ?? 0)]
  b.move.onGround = true
  if (opts.mateTeam) b.team = opts.mateTeam
  const e = g.players.get(3) as Player
  const hold = () => {
    e.move.pos = [a.move.pos[0], a.move.pos[1] + 600, a.move.pos[2]]
    e.move.vel = [0, 0, 0]
    e.move.yaw = -90
    e.health = 100000
    a.move.pos = [-1544, -1030, 224]
    a.move.vel = [0, 250, 0] // pushing speed, so the jam detect does not fire on its own
    b.move.pos = [-1544 + (mate?.[0] ?? 5000), -1030 + (mate?.[1] ?? 0), 224 + (opts.mateZ ?? 0)]
    b.move.vel = [0, 0, 0]
  }
  hold()
  if (opts.hideMate) {
    // Block only the rays aimed at the mate's chest (cone match), so a cannot see it but the far enemy stays
    // visible.
    const orig = g.map.world
    g.map.world = {
      ...orig,
      raycast: (o, d, maxDist) => {
        // Any ray ending near the mate's hull (sight line, part rays) is blocked; longer rays pass.
        const ex = o[0] + d[0] * maxDist - b.move.pos[0]
        const ey = o[1] + d[1] * maxDist - b.move.pos[1]
        const ez = o[2] + d[2] * maxDist - (b.move.pos[2] + 36)
        if (Math.hypot(ex, ey, ez) < 30) return maxDist * 0.5
        return orig.raycast(o, d, maxDist)
      },
    }
  }
  if (opts.wall) {
    // A full-height wall halfway to the enemy: a sees nothing, so it is not engaging.
    const orig = g.map.world
    const wallY = a.move.pos[1] + 100
    g.map.world = {
      ...orig,
      raycast: (o, d, maxDist) => {
        if (Math.abs(d[1]) > 1e-9) {
          const t = (wallY - o[1]) / d[1]
          if (t >= 0 && t <= maxDist) return t
        }
        return orig.raycast(o, d, maxDist)
      },
    }
  }
  // Upkeep-only rng draws legitimately shift the stream position, so a seed no longer picks the roll: force it. The enter roll
  // (cs_bot_attack.cpp:40-139) is skipped by marking the fight as already running, with a dodging, standing, not-cowardly bot.
  const rng = new Rng(2)
  hold()
  botThink(g, a, rng, prof)
  const mem = botMemOf(a)
  if (!mem) throw new Error('no mem')
  mem.attack = {
    ...mem.attack,
    lastTick: g.tick,
    dodges: true,
    crouchHold: false,
    coward: false,
    pinnedAt: g.tick + 100000,
  }
  for (let i = 0; i < 40; i++) {
    hold()
    botThink(g, a, rng, prof)
    g.tick++ // fixture does not step the world; the Upkeep cadence reads the tick
  }
  expect(mem.held).not.toBeNull() // self-coverage: Upkeep ran in this fixture
  return a
}

describe('anti-pile hold (B4c jam investigation)', () => {
  it('pushes the range band toward a visible enemy 600u out when no teammate is near', () => {
    // The control: proves the seed rolls a dodging, non-crouching bot whose attackStep pushes (dist > 525).
    expect(pile(null).input.cmd.forward).toBe(1)
  })
  it('holds when a teammate at its shoulder is nearer the enemy', () => {
    // 20u ahead on the line to the enemy: inside JAM_RANGE and closer to the target.
    expect(pile([0, 20]).input.cmd.forward).toBe(0)
  })
  it('keeps pushing when the shoulder teammate is farther from the enemy', () => {
    // 20u behind: inside JAM_RANGE but not closer.
    expect(pile([0, -20]).input.cmd.forward).toBe(1)
  })
  it('keeps pushing when the nearer teammate is beyond JAM_RANGE', () => {
    // 60u ahead: closer to the enemy but not at the bot's shoulder.
    expect(pile([0, 60]).input.cmd.forward).toBe(1)
  })
  it('the JAM_RANGE gate is at 44u: 43 holds, 45 pushes', () => {
    expect(pile([0, 43]).input.cmd.forward).toBe(0)
    expect(pile([0, 45]).input.cmd.forward).toBe(1)
  })
  it('the z gate is 72u: a teammate 71u up holds, 73u up does not', () => {
    expect(pile([0, 20], { mateZ: 71 }).input.cmd.forward).toBe(0)
    expect(pile([0, 20], { mateZ: 73 }).input.cmd.forward).toBe(1)
  })
  it('a teammate at exactly the same distance from the enemy does not hold (strict <)', () => {
    // Stacked on the bot: oD == bestD, so the strict compare lets it push.
    expect(pile([0, 0]).input.cmd.forward).toBe(1)
  })
  it('not engaging: the hold does not apply (the engaging gate)', () => {
    // The wall hides the enemy, so there is no target; the bot walks its route with a teammate ahead.
    const a = pile([0, 20], { wall: true })
    expect(a.input.cmd.forward).not.toBe(0)
  })
  it('an enemy at the shoulder is not a pile-mate (same-team check)', () => {
    // A CT 20u ahead-right, hidden from a by a cone block on its chest, is nearer the far enemy but must not
    // trigger the hold; a keeps pushing at the visible enemy. (The wall option is unused here.)
    expect(pile([20, 20], { mateTeam: 'CT', hideMate: true }).input.cmd.forward).toBe(1)
  })
})
