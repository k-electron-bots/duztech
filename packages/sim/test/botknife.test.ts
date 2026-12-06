import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { KNIFE_RANGE, KNIFE_STAB_CHANCE, knifeAttack, preyFacingBot } from '../src/botfire'
import { botHear, senseOf } from '../src/botsense'
import { Game, type GameEvent, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import { noticeAlways } from '../src/botnoticable'

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

// Row 1.198 knife branch [R]. Source: cs_bot_weapon.cpp:96-120 FireWeaponAtEnemy with a knife: swing only inside 75 (2D
// distance to the aim spot), ForceRun(5 s), attack SECONDARY (backstab) when the prey is facing away (IsPlayerFacingMe,
// bot.h:400), else 33.3 percent secondary and the rest primary, one RANDOM_FLOAT(0, 100) per swing.
const prof = { skill: 0.9, aggression: 1, reactionTime: 0.2, attackDelay: 0, legacy: false }
const fakeRng = (v: number) => ({ range: () => v }) as unknown as Rng

describe('knifeAttack (pure)', () => {
  it('constants are the source values', () => {
    expect(KNIFE_RANGE).toBe(75)
    expect(KNIFE_STAB_CHANCE).toBe(33.3)
  })
  it('out of range is no attack: 74.9 swings, 75 does not (strict)', () => {
    expect(knifeAttack(74.9, true, fakeRng(99))).toBe('primary')
    expect(knifeAttack(75, true, fakeRng(99))).toBeNull()
    expect(knifeAttack(76, false, fakeRng(0))).toBeNull()
  })
  it('a victim facing away is always backstabbed and the roll is not consumed', () => {
    let draws = 0
    const rng = { range: () => (draws++, 99) } as unknown as Rng
    expect(knifeAttack(30, false, rng)).toBe('secondary')
    expect(draws).toBe(0)
  })
  it('facing me: roll under 33.3 is secondary, 33.3 and over is primary', () => {
    expect(knifeAttack(30, true, fakeRng(33.29))).toBe('secondary')
    expect(knifeAttack(30, true, fakeRng(33.3))).toBe('primary')
    expect(knifeAttack(30, true, fakeRng(0))).toBe('secondary')
  })
  it('the roll is uniform over 0..100: about a third secondary over 20000 draws', () => {
    const rng = new Rng(7)
    let sec = 0
    for (let i = 0; i < 20000; i++) if (knifeAttack(30, true, rng) === 'secondary') sec++
    expect(sec / 20000).toBeGreaterThan(0.32)
    expect(sec / 20000).toBeLessThan(0.346)
  })
})

const hold = (foe: Player, a: Player, range: number) => {
  foe.move.pos = [a.move.pos[0], a.move.pos[1] + range, a.move.pos[2]]
  foe.move.vel = [0, 0, 0]
  foe.health = 100000
}

function duel(range: number, victimYaw: number, seed = 5) {
  const g = new Game(loadArena(), seed)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  const a = g.players.get(1) as Player
  a.move.pos = [-1544, -1030, 224]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  const foe = g.players.get(2) as Player
  const hold = () => {
    foe.move.pos = [a.move.pos[0], a.move.pos[1] + range, a.move.pos[2]]
    foe.move.vel = [0, 0, 0]
    foe.move.yaw = victimYaw
    foe.health = 100000
  }
  hold()
  const gun = newGun('knife')
  a.guns[1] = gun
  a.slot = 1
  return { g, a, foe, hold }
}

/** What the bot does on its first attack: 'primary', 'secondary' or null when it never swings in 200 ticks. */
function firstAttack(range: number, victimYaw: number, seed: number) {
  const { g, a, hold } = duel(range, victimYaw)
  const rng = new Rng(seed)
  for (let i = 0; i < 200; i++) {
    hold()
    botThink(g, a, rng, prof)
    if (a.input.fire) return { kind: 'primary', tick: g.tick }
    if (a.input.scope) return { kind: 'secondary', tick: g.tick }
    g.step()
  }
  return null
}

describe('the bot with a knife, wired', () => {
  it('swings inside the range and not outside it (aim spot offset makes the exact edge INFERRED: pinned at 50 and 100)', () => {
    expect(firstAttack(50, -90, 1)).not.toBeNull()
    expect(firstAttack(100, -90, 1)).toBeNull()
    expect(firstAttack(100, 90, 1)).toBeNull()
  })
  it('a victim facing away is backstabbed (attack2) on every seed, never swung at', () => {
    for (let s = 1; s <= 12; s++)
      expect(firstAttack(50, 90, s)?.kind, `seed ${s}`).toBe('secondary')
  })
  it('a victim facing the bot: about a third secondary over 200 seeds, both kinds occur', () => {
    let sec = 0
    for (let s = 1; s <= 200; s++) if (firstAttack(50, -90, s)?.kind === 'secondary') sec++
    expect(sec / 200).toBeGreaterThan(0.25)
    expect(sec / 200).toBeLessThan(0.42)
  })
  it('a backstab lands on a facing-away victim for 3 x the stab damage (the game melee path)', () => {
    const { g, a, foe, hold } = duel(24, 90)
    const rng = new Rng(3)
    const hp0 = foe.health
    let drop = 0
    for (let i = 0; i < 200 && drop === 0; i++) {
      hold()
      foe.health = hp0
      botThink(g, a, rng, prof)
      g.step()
      drop = hp0 - foe.health
    }
    expect(drop).toBeGreaterThan(100)
  })
  it('engaging with the knife inside range forces running for 5 s (ForceRun)', () => {
    const { g, a, hold } = duel(50, -90)
    const rng = new Rng(2)
    for (let i = 0; i < 100; i++) {
      hold()
      botThink(g, a, rng, prof)
      g.step()
    }
    const until = botMemOf(a)?.mustRunUntil ?? 0
    expect(until).toBeGreaterThan(g.tick)
    expect(until - g.tick).toBeLessThanOrEqual(500)
  })
})

// Row 1.198, found by the 1.193 sweep of the same event path. Source: cs_bot_event.cpp:268-272, OnEvent for
// EVENT_WEAPON_FIRED, EVENT_WEAPON_FIRED_ON_EMPTY and EVENT_WEAPON_RELOADED: `if (m_enemy == pEntity && IsUsingKnife())
// ForceRun(5.0f)`. The event goes to each bot, which acts only when the sender is its own current enemy.
describe('ForceRun on the current enemy making a gun noise (cs_bot_event.cpp:268-272)', () => {
  function trio() {
    const g = new Game(loadArena(), 3)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.addPlayer(2, 'b', 'CT', true)
    g.addPlayer(3, 'c', 'CT', true)
    g.addPlayer(4, 'd', 'T', true)
    g.step()
    const a = g.players.get(1) as Player
    const mate = g.players.get(4) as Player
    for (const p of [a, mate]) p.guns[1] = newGun('knife')
    a.slot = 1
    mate.slot = 1
    return { g, a, mate, foe: g.players.get(2) as Player, other: g.players.get(3) as Player }
  }
  const ev = (t: 'shot' | 'dry' | 'reload', id: number) =>
    t === 'shot'
      ? ({
          t,
          id,
          from: [0, 0, 0],
          dirs: [],
          ends: [],
          worldHits: [],
          silenced: false,
        } as unknown as GameEvent)
      : ({ t, id } as unknown as GameEvent)
  for (const kind of ['shot', 'dry', 'reload'] as const) {
    it(`a knife bot whose enemy fires a ${kind} event runs for 5 s`, () => {
      const { g, a, foe } = trio()
      senseOf(a).enemyId = foe.id
      botHear(g, [ev(kind, foe.id)], new Rng(1))
      expect(senseOf(a).forceRunUntil).toBe(g.tick + 500)
    })
  }
  it('no ForceRun for a bot that is not holding a knife', () => {
    const { g, a, foe } = trio()
    a.slot = 2
    senseOf(a).enemyId = foe.id
    botHear(g, [ev('shot', foe.id)], new Rng(1))
    expect(senseOf(a).forceRunUntil).toBe(0)
  })
  it('none when the sender is not the bot enemy, and none when it has no enemy', () => {
    const { g, a, other } = trio()
    senseOf(a).enemyId = 2
    botHear(g, [ev('reload', other.id)], new Rng(1))
    expect(senseOf(a).forceRunUntil).toBe(0)
    senseOf(a).enemyId = -1
    botHear(g, [ev('shot', 2)], new Rng(1))
    expect(senseOf(a).forceRunUntil).toBe(0)
  })
  it('routed to the engaged bot only, not broadcast to a teammate', () => {
    const { g, a, mate, foe } = trio()
    senseOf(a).enemyId = foe.id
    senseOf(mate).enemyId = -1
    botHear(g, [ev('dry', foe.id)], new Rng(1))
    expect(senseOf(a).forceRunUntil).toBeGreaterThan(0)
    expect(senseOf(mate).forceRunUntil).toBe(0)
  })
  it('wired: a far engaged knife bot that would walk (over 700, skill over 0.4) runs after the noise', () => {
    const walkAfter = (noise: boolean) => {
      const { g, a, foe } = duel(800, -90)
      const rng = new Rng(4)
      let walk = true
      for (let i = 0; i < 40; i++) {
        hold(foe, a, 800)
        botThink(g, a, rng, prof)
        if (i === 20 && noise) botHear(g, [ev('shot', foe.id)], rng)
        if (i === 25) walk = a.input.cmd.walk === true
        g.step()
      }
      return walk
    }
    expect(walkAfter(false)).toBe(true)
    expect(walkAfter(true)).toBe(false)
  })
})

// IsPlayerFacingMe (bot.h:400) builds the victim's forward from v_angle + punchangle, so the victim's punch yaw can push
// a near-perpendicular victim across the backstab boundary. toBot is the victim-to-bot offset's sign: facing is
// dot(forward, victimOrigin - botOrigin) < 0.
describe('preyFacingBot (punch yaw in the facing vector)', () => {
  // Bot at origin, victim at (100,0): botToVictim = (100,0). Facing the bot means forward.x < 0, i.e. yaw in (90,270).
  it('no punch: 89 is away, 91 is facing', () => {
    expect(preyFacingBot(89, 0, 100, 0)).toBe(false)
    expect(preyFacingBot(91, 0, 100, 0)).toBe(true)
  })
  it('positive punch yaw pushes a yaw-89 victim across the boundary', () => {
    expect(preyFacingBot(89, 2, 100, 0)).toBe(true)
    expect(preyFacingBot(89, 0.5, 100, 0)).toBe(false)
  })
  it('negative punch yaw pushes a yaw-91 victim back across the boundary', () => {
    expect(preyFacingBot(91, -2, 100, 0)).toBe(false)
    expect(preyFacingBot(91, -0.5, 100, 0)).toBe(true)
  })
})
