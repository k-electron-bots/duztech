import { describe, expect, it } from 'vitest'
import { Room } from '../src/room'

// Spec 007 (reshaped 2026-12-06, Karim + judge): one team max size M (1..6) and a fill-empty-slots-with-bots
// toggle; the quota tops each side up to M minus its humans and prunes as humans join. bot_join_after_player,
// bot_auto_vacate, difficulty and the one-per-tick cadence are unchanged.
/** The quota adds or kicks one bot per tick (row 1.174a), so a settled room needs a few ticks. */
const settle = (r: Room) => {
  for (let i = 0; i < 12; i++) r.tick()
}
const mk = () => new Room('BCDFG', 7, () => 0)
const join = (r: Room, name = 'h', team?: 'T' | 'CT') => {
  const id = r.join(name, { send() {} }) as number
  if (team) r.setTeam(id, team)
  return id
}
const bots = (r: Room, team: 'T' | 'CT') =>
  [...r.game.players.values()].filter((p) => p.bot && p.team === team).length
const humans = (r: Room, team: 'T' | 'CT') =>
  [...r.game.players.values()].filter((p) => !p.bot && p.team === team).length

describe('team max + fill with bots', () => {
  it('defaults: M 6 and fill ON - one human on T gives a full 6v6', () => {
    const r = mk()
    expect(r.teamMax).toBe(6)
    expect(r.fillBotsOn).toBe(true)
    join(r, 'h', 'T')
    settle(r)
    expect([humans(r, 'T'), bots(r, 'T'), bots(r, 'CT')]).toEqual([1, 5, 6])
  })

  it('fills each side to M minus its humans', () => {
    const r = mk()
    r.setTeamMax(3)
    join(r, 'h', 'T')
    join(r, 'b', 'T')
    settle(r)
    expect([humans(r, 'T'), bots(r, 'T'), bots(r, 'CT')]).toEqual([2, 1, 3])
  })

  it('clamps M to 1..6', () => {
    const r = mk()
    r.setTeamMax(9)
    expect(r.teamMax).toBe(6)
    r.setTeamMax(0)
    expect(r.teamMax).toBe(1)
    r.setTeamMax(Number.NaN)
    expect(r.teamMax).toBe(1) // invalid input keeps the current value
  })

  it('prunes one bot per tick as a human joins a side (join prune)', () => {
    const r = mk()
    join(r, 'h', 'T')
    settle(r)
    expect(bots(r, 'T')).toBe(5)
    const before = bots(r, 'T') + bots(r, 'CT')
    join(r, 'b', 'T')
    const seen: number[] = []
    for (let i = 0; i < 3; i++) {
      r.tick()
      seen.push(bots(r, 'T') + bots(r, 'CT'))
    }
    expect(seen).toEqual([before - 1, before - 1, before - 1]) // one human displaces exactly one bot, at once
    settle(r)
    expect([humans(r, 'T'), bots(r, 'T')]).toEqual([2, 4])
  })

  it('join prune at a partial side (M=3): the fill branch, not auto_vacate, removes the surplus bot', () => {
    const r = mk()
    r.setTeamMax(3)
    join(r, 'h', 'T')
    settle(r)
    expect([humans(r, 'T'), bots(r, 'T')]).toEqual([1, 2]) // T holds its 3 seats
    join(r, 'b', 'T') // the side is not full: no auto_vacate kick, the human just takes a seat
    expect([humans(r, 'T'), bots(r, 'T')]).toEqual([2, 2])
    r.tick() // want(T) = 3 - 2 = 1: the fill prunes the surplus, one per tick
    expect([humans(r, 'T'), bots(r, 'T')]).toEqual([2, 1])
    settle(r)
    expect([humans(r, 'T'), bots(r, 'T')]).toEqual([2, 1])
  })

  it('tops up as humans leave', () => {
    const r = mk()
    const a = join(r, 'a', 'T')
    join(r, 'b', 'T')
    settle(r)
    expect(bots(r, 'T')).toBe(4)
    r.leave(a)
    settle(r)
    expect([humans(r, 'T'), bots(r, 'T')]).toEqual([1, 5])
  })

  it('fill OFF prunes every bot, one per tick, and adds none', () => {
    const r = mk()
    join(r, 'h', 'T')
    settle(r)
    const total = () => bots(r, 'T') + bots(r, 'CT')
    expect(total()).toBe(11)
    r.setFillBots(false)
    const seen: number[] = []
    for (let i = 0; i < 3; i++) {
      r.tick()
      seen.push(total())
    }
    expect(seen).toEqual([10, 9, 8]) // one kick per tick
    settle(r)
    settle(r)
    expect(total()).toBe(0)
    expect(humans(r, 'T')).toBe(1)
  })

  it('humans are never pruned: M below the human count of a side zeroes its bots, keeps its humans, no refusal', () => {
    const r = mk()
    join(r, 'a', 'T')
    settle(r) // let CT fill first, or the limitteams rule refuses the third T join
    join(r, 'b', 'T') // each join kicks a bot off the full side [R bot_auto_vacate]
    join(r, 'c', 'T')
    settle(r)
    expect(humans(r, 'T')).toBe(3)
    r.setTeamMax(2)
    settle(r)
    expect([humans(r, 'T'), bots(r, 'T')]).toEqual([3, 0])
    expect(bots(r, 'CT')).toBe(2)
  })

  it('the last human leaving empties the bots [R bot_join_after_player]', () => {
    const r = mk()
    const h = join(r, 'h', 'T')
    settle(r)
    expect(bots(r, 'CT')).toBe(6)
    r.leave(h)
    settle(r)
    expect(bots(r, 'T') + bots(r, 'CT')).toBe(0)
  })

  it('adds no bots until a human has picked a team [R bot_join_after_player = 1]', () => {
    const r = mk()
    join(r, 'lurker') // no team yet
    for (let i = 0; i < 5; i++) r.tick()
    expect(bots(r, 'T') + bots(r, 'CT')).toBe(0)
    expect(r.game.awaitingStart).toBe(true)
  })

  it('a human picking a full side kicks one bot to make room [R bot_auto_vacate]', () => {
    const r = mk()
    join(r, 'a', 'T')
    settle(r)
    expect([bots(r, 'T'), humans(r, 'T')]).toEqual([5, 1])
    const b = join(r, 'b')
    expect(r.setTeam(b, 'T')).toBe(true)
    expect([bots(r, 'T'), humans(r, 'T')]).toEqual([4, 2])
    settle(r)
    expect(bots(r, 'T') + humans(r, 'T')).toBe(6) // the vacated slot is not refilled while the side is full
  })

  it('a side never exceeds 6 players', () => {
    const r = mk()
    for (let i = 0; i < 4; i++) join(r, `h${i}`, 'T')
    settle(r)
    expect(bots(r, 'T') + humans(r, 'T')).toBeLessThanOrEqual(6)
  })
})

describe('bot difficulty', () => {
  it('defaults to NORMAL', () => {
    expect(mk().botDifficulty).toBe(1)
  })
  it('gives each bot a profile of the chosen level', () => {
    const r = mk()
    r.setBotDifficulty(3)
    r.setTeamMax(3)
    join(r, 'h', 'T')
    settle(r)
    let n = 0
    for (const p of r.game.players.values()) {
      if (!p.bot) continue
      n++
      expect(r.botProfileOf(p.id)?.skill).toBeGreaterThanOrEqual(0.9)
    }
    expect(n).toBe(5)
  })
  it('changing the level redraws every bot [U]', () => {
    const r = mk()
    r.setBotDifficulty(3)
    r.setTeamMax(3)
    join(r, 'h', 'T')
    settle(r)
    r.setBotDifficulty(0)
    for (const p of r.game.players.values()) {
      if (!p.bot) continue
      expect(r.botProfileOf(p.id)?.skill).toBeLessThanOrEqual(0.25)
    }
  })
  it('ignores a level outside 0..3', () => {
    const r = mk()
    r.setBotDifficulty(7 as 3)
    expect(r.botDifficulty).toBe(1)
  })
})

// Room wiring: Room.tick must hand each bot its own drawn profile (a constant skill for every bot would fail this).
describe('room passes the drawn profile to botThink', () => {
  const firstBotShot = (difficulty: 0 | 1 | 2 | 3): number => {
    const r = new Room('BCDFG', 11, () => 0)
    r.setBotDifficulty(difficulty)
    r.game.awaitingStart = false
    r.setTeamMax(1) // 1v1: one T bot, no CT bots
    const h = join(r, 'h', 'CT')
    settle(r)
    const bot = [...r.game.players.values()].find((p) => p.bot)
    const human = r.game.players.get(h)
    if (!bot || !human) throw new Error('setup')
    bot.move.pos = [-1540.68, 35, 224.03]
    bot.move.onGround = true
    bot.move.yaw = 90
    human.move.pos = [-1540.68, 335, 224.03]
    r.game.freezeUntilTick = 0
    r.game.phase = 'live'
    for (let t = 1; t <= 600; t++) {
      r.tick()
      if (bot.input.fire) return t
    }
    return 600
  }
  it('an expert bot opens fire well before an easy one in the same spot', () => {
    const easy = firstBotShot(0)
    const expert = firstBotShot(3)
    expect(expert + 50).toBeLessThan(easy)
  })
})

describe('removing a bot drops its profile', () => {
  it('lowering a side frees the removed bot profile', () => {
    const r = mk()
    r.setTeamMax(3)
    join(r, 'h', 'CT')
    settle(r)
    const ids = [...r.game.players.values()].filter((p) => p.bot).map((p) => p.id)
    expect(ids.length).toBe(5)
    expect(ids.every((id) => r.botProfileOf(id) !== undefined)).toBe(true)
    r.setTeamMax(1) // T loses both bots (its human stays), CT drops to one
    for (let i = 0; i < 12; i++) r.tick()
    const gone = ids.filter((id) => !r.game.players.has(id))
    expect(gone.length).toBe(4)
    for (const id of gone) expect(r.botProfileOf(id)).toBeUndefined()
  })
})

describe('bot hearing wiring', () => {
  it('Room.tick feeds the step events of game.step() to botHear: a CT bot hears a running T human', async () => {
    const { senseOf } = await import('@duztech/sim')
    const r = mk()
    r.setTeamMax(1) // 1v1: one CT bot, no T bots
    const h = join(r, 'h', 'T')
    for (let i = 0; i < 5; i++) r.tick()
    const g = r.game
    const bot = [...g.players.values()].find((p) => p.bot && p.team === 'CT')
    const human = g.players.get(h)
    if (!bot || !human) throw new Error('setup')
    expect(senseOf(bot).heard).toBeNull()
    bot.alive = true
    human.alive = true
    // The runner's velocity is re-asserted after step(): frozen pmove runs at maxspeed 0 (1.45), which clamps speed to 0.
    // The 500 offset keeps the d < range gate (botaudible: step range 1100) exercised.
    human.move.pos = [bot.move.pos[0] + 500, bot.move.pos[1], bot.move.pos[2]]
    const real = g.step.bind(g)
    g.step = () => {
      const events = real()
      human.move.vel = [250, 0, 0]
      return [...events, { t: 'step', id: h, volume: 0.65, surface: 'concrete' }] as never
    }
    settle(r)
    expect(senseOf(bot).heard).not.toBeNull()
  })
})

describe('one team change per death message', () => {
  it('names the once-per-death rule, not "team is full"', () => {
    const r = new Room('X', 1)
    const id = r.join('a', { send: () => {} }) as number
    r.setTeam(id, 'T')
    r.setTeam(id, 'CT')
    const p = r.game.players.get(id)
    if (!p) throw new Error('no player')
    p.alive = false
    p.numSpawns = 1
    p.teamChanged = true
    expect(r.teamRefusalMessage(id, 'T')).toBe('You can only change teams once per death.')
    expect(r.setTeam(id, 'T')).toBe(false)
  })
})

describe('chooseteam assigns a random appearance (menu retired, Karim deviation)', () => {
  it('setTeam leaves the player with an appearance slot in 1..4 and spawns without a pick', () => {
    const r = new Room('APPRN', 3, () => 0)
    r.game.awaitingStart = false
    const a = r.join('a', { send: () => {} }) as number
    const b = r.join('b', { send: () => {} }) as number
    r.setTeam(a, 'T')
    r.setTeam(b, 'CT')
    for (let i = 0; i < 400; i++) r.tick()
    const p = r.game.players.get(a)
    expect(p?.appearance).toBeGreaterThanOrEqual(1)
    expect(p?.appearance).toBeLessThanOrEqual(4)
    expect(p?.alive).toBe(true) // no joinclass gate
  })
  it('an own-team pick by a DEAD player who already changed is also a no-op, not a refusal (review blocker)', () => {
    const r = new Room('OWNDED', 3, () => 0)
    r.game.awaitingStart = false
    const a = r.join('a', { send: () => {} }) as number
    const b = r.join('b', { send: () => {} }) as number
    r.setTeam(a, 'T')
    r.setTeam(b, 'CT')
    for (let i = 0; i < 400; i++) r.tick()
    const p = r.game.players.get(a)
    expect(p?.alive).toBe(true)
    expect(r.setTeam(a, 'CT')).toBe(true) // living cross-team switch: dies, m_bTeamChanged set
    expect(p?.alive).toBe(false)
    expect(p?.teamChanged).toBe(true)
    expect(r.teamRefusalMessage(a, 'CT')).toBeNull() // own team: silent, no "once per death"
    expect(r.setTeam(a, 'CT')).toBe(true)
    expect(p?.team).toBe('CT')
    expect(p?.deaths).toBe(1) // only the switch kill
  })
  it('an own-team pick is a harmless no-op: the living player is not killed', () => {
    const r = new Room('OWNTM', 3, () => 0)
    r.game.awaitingStart = false
    const a = r.join('a', { send: () => {} }) as number
    r.setTeam(a, 'T')
    for (let i = 0; i < 400; i++) r.tick()
    const p = r.game.players.get(a)
    expect(p?.alive).toBe(true)
    expect(r.setTeam(a, 'T')).toBe(true) // own team: no-op (judge addendum on #338)
    expect(p?.team).toBe('T')
    expect(p?.alive).toBe(true)
    expect(p?.deaths).toBe(0)
  })
})
