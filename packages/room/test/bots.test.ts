import { describe, expect, it } from 'vitest'
import { Room } from '../src/room'

// Spec 007: per-side bot counts (0..5), difficulty, bot_join_after_player, bot_auto_vacate.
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

describe('per-side bot fill', () => {
  it('fills each side with its own number of bots, counted apart from humans', () => {
    const r = mk()
    r.setBots({ T: 2, CT: 3 })
    const h = join(r, 'h', 'T')
    settle(r)
    expect(humans(r, 'T')).toBe(1)
    expect(bots(r, 'T')).toBe(2)
    expect(bots(r, 'CT')).toBe(3)
    expect(h).toBeGreaterThan(0)
  })

  it('the last human leaving empties the bots [R bot_join_after_player]', () => {
    const r = mk()
    r.setBots({ T: 2, CT: 2 })
    const h = join(r, 'h', 'T')
    settle(r)
    expect(bots(r, 'CT')).toBe(2)
    r.leave(h)
    settle(r)
    expect(bots(r, 'T') + bots(r, 'CT')).toBe(0)
  })

  it('a plain number sets both sides', () => {
    const r = mk()
    r.setBots(4)
    join(r, 'h', 'CT')
    settle(r)
    expect([bots(r, 'T'), bots(r, 'CT')]).toEqual([4, 4])
  })

  it('clamps each side to 0..5 (the team cap stays 6)', () => {
    const r = mk()
    r.setBots({ T: 9, CT: -3 })
    join(r, 'h', 'T')
    settle(r)
    expect([bots(r, 'T'), bots(r, 'CT')]).toEqual([5, 0])
    expect(r.botCounts).toEqual({ T: 5, CT: 0 })
  })

  it('adds no bots until a human has picked a team [R bot_join_after_player = 1]', () => {
    const r = mk()
    r.setBots({ T: 3, CT: 3 })
    join(r, 'lurker') // no team yet
    for (let i = 0; i < 5; i++) r.tick()
    expect(bots(r, 'T') + bots(r, 'CT')).toBe(0)
    expect(r.game.awaitingStart).toBe(true)
  })

  it('lowering a side removes its bots, never humans; 0 removes all', () => {
    const r = mk()
    r.setBots({ T: 5, CT: 5 })
    join(r, 'h', 'T')
    settle(r)
    r.setBots({ T: 2, CT: 0 })
    settle(r)
    expect([bots(r, 'T'), bots(r, 'CT'), humans(r, 'T')]).toEqual([2, 0, 1])
  })

  it('raising a side adds bots up to the new number', () => {
    const r = mk()
    r.setBots({ T: 1, CT: 1 })
    join(r, 'h', 'T')
    settle(r)
    r.setBots({ T: 3, CT: 4 })
    settle(r)
    expect([bots(r, 'T'), bots(r, 'CT')]).toEqual([3, 4])
  })

  it('a human joining a side with room does not remove a bot [R: normal quota mode]', () => {
    const r = mk()
    r.setBots({ T: 3, CT: 3 })
    join(r, 'a', 'T')
    settle(r)
    join(r, 'b', 'T')
    expect([bots(r, 'T'), humans(r, 'T')]).toEqual([3, 2])
  })

  it('a human picking a full side kicks one bot to make room [R bot_auto_vacate]', () => {
    const r = mk()
    r.setBots({ T: 5, CT: 5 })
    join(r, 'a', 'T')
    settle(r)
    expect([bots(r, 'T'), humans(r, 'T')]).toEqual([5, 1])
    const b = join(r, 'b')
    expect(r.setTeam(b, 'T')).toBe(true)
    expect([bots(r, 'T'), humans(r, 'T')]).toEqual([4, 2])
    settle(r)
    settle(r)
    expect(bots(r, 'T') + humans(r, 'T')).toBe(6) // the vacated slot is not refilled while the side is full
  })

  it('when the humans leave, the side is topped up again to its number', () => {
    const r = mk()
    r.setBots({ T: 5, CT: 5 })
    const a = join(r, 'a', 'T')
    settle(r)
    const b = join(r, 'b')
    r.setTeam(b, 'T')
    r.leave(a)
    r.leave(b)
    const c = join(r, 'c', 'CT')
    settle(r)
    expect(c).toBeGreaterThan(0)
    expect(bots(r, 'T')).toBe(5)
  })

  it('a side never exceeds 6 players', () => {
    const r = mk()
    r.setBots({ T: 5, CT: 5 })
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
    r.setBots({ T: 3, CT: 3 })
    join(r, 'h', 'T')
    settle(r)
    for (const p of r.game.players.values()) {
      if (!p.bot) continue
      expect(r.botProfileOf(p.id)?.skill).toBeGreaterThanOrEqual(0.9)
    }
  })
  it('changing the level redraws every bot [U]', () => {
    const r = mk()
    r.setBotDifficulty(3)
    r.setBots({ T: 3, CT: 3 })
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
    r.setBots({ T: 1, CT: 0 })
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
    r.setBots({ T: 3, CT: 0 })
    join(r, 'h', 'CT')
    settle(r)
    const ids = [...r.game.players.values()].filter((p) => p.bot).map((p) => p.id)
    expect(ids.length).toBe(3)
    expect(ids.every((id) => r.botProfileOf(id) !== undefined)).toBe(true)
    r.setBots({ T: 1, CT: 0 })
    settle(r)
    const gone = ids.filter((id) => !r.game.players.has(id))
    expect(gone.length).toBe(2)
    for (const id of gone) expect(r.botProfileOf(id)).toBeUndefined()
  })
})

describe('bot hearing wiring', () => {
  it('Room.tick feeds the step events of game.step() to botHear: a CT bot hears a running T human', async () => {
    const { senseOf } = await import('@duztech/sim')
    const r = mk()
    r.setBots({ T: 0, CT: 1 })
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
