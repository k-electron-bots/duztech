import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { cadenceEveryFrame, cadenceReset } from './support/cadence-seam'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import { noticeAlways } from '../src/botnoticable'

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

// Spec 010 B1: the attack state's inputs as botThink supplies them (watch counts, sniper flag, range decision).
const map = loadArena()
const prof = (skill: number, aggression: number) => ({
  skill,
  aggression,
  reactionTime: 0.2,
  attackDelay: 0,
  legacy: false,
})

function setup(opts: { foes: number; friend: boolean; weapon?: string }) {
  const g = new Game(map, 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  if (opts.foes >= 2) g.addPlayer(3, 'c', 'CT', false)
  if (opts.friend) g.addPlayer(4, 'd', 'T', false)
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  const a = g.players.get(1) as Player
  a.move.pos = [-1544, -1030, 224]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  const place = (id: number, dx: number, dy: number) => {
    const o = g.players.get(id) as Player
    o.move.pos = [a.move.pos[0] + dx, a.move.pos[1] + dy, a.move.pos[2]]
    o.move.yaw = -90
  }
  place(2, 0, 600)
  if (opts.foes >= 2) place(3, 60, 600)
  if (opts.friend) place(4, -60, 100)
  if (opts.weapon) {
    const gun = newGun(opts.weapon)
    gun.reserve = 30
    a.guns[1] = gun
    a.slot = 1
  }
  return { g, a }
}

describe('outnumbered comes from what the bot has seen (cs_bot.cpp:659-673, cs_bot_vision.cpp:735-897)', () => {
  // Decision logic (who the bot counts, what it chooses) read on single thinks: every think is a full Update (test seam).
  beforeEach(() => cadenceEveryFrame())
  afterEach(() => cadenceReset())
  const firstForward = (foes: number, friend: boolean, seed: number) => {
    const { g, a } = setup({ foes, friend })
    botThink(g, a, new Rng(seed), prof(0.5, 0))
    return { fwd: a.input.cmd.forward, m: botMemOf(a) }
  }
  it('two enemies in view and no friend: an aggression 0 bot is a coward and starts the retreat timer at once', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = firstForward(2, false, seed)
      expect(r.m?.attack.coward).toBe(true)
      // 3 to 15 s from tick 1, at 100 ticks a second.
      expect(r.m?.attack.retreatUntil).toBeGreaterThanOrEqual(1 + 300)
      expect(r.m?.attack.retreatUntil).toBeLessThanOrEqual(1 + 1500)
    }
  })
  it('seam off: at real cadence the coward decision lands within one Update period (12 ticks) of the first think', () => {
    cadenceReset()
    for (let seed = 1; seed <= 20; seed++) {
      const { g, a } = setup({ foes: 2, friend: false })
      const rng = new Rng(seed)
      let coward = false
      for (let t = 0; t < 13 && !coward; t++) {
        botThink(g, a, rng, prof(0.5, 0))
        coward = botMemOf(a)?.attack.coward === true
        g.step()
      }
      expect(coward).toBe(true)
    }
  })
  it('one enemy: not outnumbered, no fall back', () => {
    for (let seed = 1; seed <= 20; seed++)
      expect(firstForward(1, false, seed).m?.attack.retreatUntil).toBe(0)
  })
  it('two enemies and one friend in line of sight: friends 1 is not below enemies 2 minus 1, so no fall back', () => {
    for (let seed = 1; seed <= 20; seed++)
      expect(firstForward(2, true, seed).m?.attack.retreatUntil).toBe(0)
  })
})

describe('a bot holding a sniper rifle never dodges; a pistol bot of the same skill does', () => {
  let liveTicks = 0
  const sideways = (weapon: string) => {
    let n = 0
    liveTicks = 0
    for (let seed = 1; seed <= 24; seed++) {
      const { g, a } = setup({ foes: 1, friend: false, weapon })
      const foe = g.players.get(2) as Player
      foe.move.pos = [a.move.pos[0], a.move.pos[1] + 900, a.move.pos[2]]
      const rng = new Rng(seed)
      for (let i = 0; i < 120; i++) {
        foe.health = 100000 // the foe stays alive for the whole run, so every tick counts
        botThink(g, a, rng, prof(1, 1))
        if (foe.alive) liveTicks++
        if (a.input.cmd.side !== 0) n++
        g.step()
      }
    }
    expect(liveTicks).toBe(24 * 120)
    return n
  }
  it('awp: no sideways input at all', () => expect(sideways('awp')).toBe(0))
  it('usp at skill 1: it strafes', () => expect(sideways('usp')).toBeGreaterThan(50))
})

describe('the watch record resets at a new round', () => {
  // Decision logic (who the bot counts, what it chooses) read on single thinks: every think is a full Update (test seam).
  beforeEach(() => cadenceEveryFrame())
  afterEach(() => cadenceReset())
  it('kept within a round, replaced when the round start tick changes', () => {
    const { g, a } = setup({ foes: 2, friend: false })
    const rng = new Rng(3)
    botThink(g, a, rng, prof(0.5, 0))
    const w1 = botMemOf(a)?.watch
    expect(w1).toBeDefined()
    g.step()
    botThink(g, a, rng, prof(0.5, 0))
    expect(botMemOf(a)?.watch).toBe(w1)
    g.freezeUntilTick = 999
    botThink(g, a, rng, prof(0.5, 0))
    expect(botMemOf(a)?.watch).not.toBe(w1)
  })
})

describe('botThink wiring literals (spec 010 B1 review)', () => {
  // Decision logic (who the bot counts, what it chooses) read on single thinks: every think is a full Update (test seam).
  beforeEach(() => cadenceEveryFrame())
  afterEach(() => cadenceReset())
  const think = (
    opts: Parameters<typeof setup>[0],
    seed: number,
    ticks: number,
    skill = 1,
    aggr = 1,
  ) => {
    const { g, a } = setup(opts)
    const rng = new Rng(seed)
    let dodged = 0
    const foe = g.players.get(2) as Player
    for (let i = 0; i < ticks; i++) {
      // The foe faces the bot every tick (IsPlayerFacingMe gates dodging, cs_bot_attack.cpp:509). g.step() resets a non-bot's yaw to its input
      // yaw, so without this the foe faced the bot only on the first think: the old pin counted that one dodge window (every-tick cadence).
      foe.move.yaw = -90
      botThink(g, a, rng, prof(skill, aggr))
      if ((botMemOf(a)?.attack.dodgeState ?? 0) !== 0) dodged++
      g.step()
    }
    return { g, a, dodged }
  }
  it('the same setup: a pistol bot at skill 1 enters dodge states, an AWP bot never does (sniper flag)', () => {
    cadenceReset() // a count of ticks in a state: real cadence, not the seam
    // Expected at real cadence: 80 percent of bots dodge (dodgeChance 80 x skill 1, cs_bot_attack.cpp:123; the sim's roll is attackStep, botattack.ts:157 `dodgeChance = 80 * skill`), and a dodging bot is in a non-STEADY state
    // 2/3 of the time (the next state differs from the current one, :520-526), so about 0.53 of engaged ticks; the literal 200 of 1200 is under it.
    let usp = 0
    let awp = 0
    for (let seed = 1; seed <= 12; seed++) {
      usp += think({ foes: 1, friend: false, weapon: 'usp' }, seed, 100).dodged
      awp += think({ foes: 1, friend: false, weapon: 'awp' }, seed, 100).dodged
    }
    expect(usp).toBeGreaterThan(200)
    expect(awp).toBe(0)
  })
  it('seam off: at real cadence over 100 ticks a pistol bot at skill 1 still enters dodge states and an AWP bot never does', () => {
    cadenceReset()
    let usp = 0
    let awp = 0
    for (let seed = 1; seed <= 12; seed++) {
      usp += think({ foes: 1, friend: false, weapon: 'usp' }, seed, 100).dodged
      awp += think({ foes: 1, friend: false, weapon: 'awp' }, seed, 100).dodged
    }
    expect(usp).toBeGreaterThan(0)
    expect(awp).toBe(0)
  })
  it('a knife bot beyond 500u keeps closing in and never crouch-holds (knife flag, knife forward rule)', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { g, a } = setup({ foes: 1, friend: false })
      a.slot = 3
      ;(g.players.get(2) as Player).move.pos = [a.move.pos[0], a.move.pos[1] + 900, a.move.pos[2]]
      const rng = new Rng(seed)
      botThink(g, a, rng, prof(0.5, 1))
      expect(botMemOf(a)?.attack.crouchHold).toBe(false)
      expect(a.input.cmd.forward).toBe(1)
    }
  })
  it('a knife bot at 200u with skill 0.5 does not back off into the range band', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { g, a } = setup({ foes: 1, friend: false })
      a.slot = 3
      ;(g.players.get(2) as Player).move.pos = [a.move.pos[0], a.move.pos[1] + 200, a.move.pos[2]]
      botThink(g, a, new Rng(seed), prof(0.5, 1))
      expect(a.input.cmd.forward).toBe(1)
    }
  })
  const retreatSeeds = (build: () => { g: Game; a: Player }) => {
    let n = 0
    for (let seed = 1; seed <= 12; seed++) {
      const { g, a } = build()
      botThink(g, a, new Rng(seed), prof(0.5, 0))
      if ((botMemOf(a)?.attack.retreatUntil ?? 0) > 0) n++
    }
    return n
  }
  it('a dead friend in line of sight is not a friend', () => {
    expect(
      retreatSeeds(() => {
        const r = setup({ foes: 2, friend: true })
        const f = r.g.players.get(4) as Player
        f.alive = false
        return r
      }),
    ).toBe(12)
  })
  it('a teammate behind a wall is not a friend, the same teammate with a clear line is', () => {
    const at = (r: number) => () => {
      const x = setup({ foes: 2, friend: true })
      const f = x.g.players.get(4) as Player
      const c = Math.cos(Math.PI / 3)
      const sn = Math.sin(Math.PI / 3)
      f.move.pos = [x.a.move.pos[0] + r * c, x.a.move.pos[1] + r * sn, x.a.move.pos[2]]
      return x
    }
    expect(retreatSeeds(at(1600))).toBe(12)
    expect(retreatSeeds(at(1200))).toBe(0)
  })
  it('a live teammate in line of sight is a friend; a foe behind the bot is not', () => {
    expect(retreatSeeds(() => setup({ foes: 2, friend: true }))).toBe(0)
    // Two foes in view plus a third behind the bot (outside the view cone, clear line): enemies seen stay 2.
    expect(
      retreatSeeds(() => {
        const r = setup({ foes: 2, friend: false })
        r.g.addPlayer(6, 'e', 'CT', false)
        const o = r.g.players.get(6) as Player
        o.alive = true
        o.health = 100
        o.move.pos = [r.a.move.pos[0], r.a.move.pos[1] - 300, r.a.move.pos[2]]
        o.move.yaw = 90
        return r
      }),
    ).toBe(12)
  })
  it('an enemy outside the view cone is not counted as seen', () => {
    // One foe in view, one behind the bot: enemies seen 1, so not outnumbered.
    expect(
      retreatSeeds(() => {
        const r = setup({ foes: 1, friend: false })
        r.g.addPlayer(6, 'e', 'CT', false)
        const o = r.g.players.get(6) as Player
        o.alive = true
        o.health = 100
        o.move.pos = [r.a.move.pos[0], r.a.move.pos[1] - 300, r.a.move.pos[2]]
        return r
      }),
    ).toBe(0)
  })
})
