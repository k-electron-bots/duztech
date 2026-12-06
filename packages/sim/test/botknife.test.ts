import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { KNIFE_RANGE, KNIFE_STAB_CHANCE, knifeAttack } from '../src/botfire'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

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
