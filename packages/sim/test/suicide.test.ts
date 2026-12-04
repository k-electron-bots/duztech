import { describe, expect, it } from 'vitest'
import { TICK_RATE } from '../src/constants'
import { Game, type GameEvent, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Row 1.163 [R]: client.cpp:374-385 ClientKill (1 s self-cooldown armed by every attempt that passes the
// time gate, even one Kill then refuses) + player.cpp:10960 CBasePlayer::Kill (refused when observing;
// health 0 through the normal death path: frags -1 / deaths +1 per row 1.50). No freeze gate in the source.
const mk = (freeze = false) => {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  if (freeze) g.startRound()
  g.step()
  return { g, a, b }
}
/** One tick with the suicide command down (or released). */
const press = (g: Game, p: Player, on = true): GameEvent[] => {
  p.input = { ...p.input, suicide: on }
  return g.step()
}
const run = (g: Game, ticks: number) => {
  for (let i = 0; i < ticks; i++) g.step()
}
const revive = (p: Player) => {
  p.alive = true
  p.health = 100
  p.deaths = 0
  p.kills = 0
}
const selfKills = (ev: GameEvent[]) => ev.filter((e) => e.t === 'kill')

describe('suicide command (row 1.163)', () => {
  it('kills the player: health 0, dead, frags -1, deaths +1, one self kill event', () => {
    const { g, a } = mk()
    const ev = press(g, a)
    expect(a.alive).toBe(false)
    expect(a.health).toBe(0)
    expect(a.kills).toBe(-1)
    expect(a.deaths).toBe(1)
    expect(selfKills(ev)).toEqual([
      { t: 'kill', killer: a.id, victim: a.id, weapon: 'suicide', headshot: false },
    ])
  })

  it('works during freeze time (no freeze gate in the source)', () => {
    const { g, a } = mk(true)
    expect(g.phase).toBe('freeze')
    expect(g.tick).toBeLessThan(g.freezeUntilTick)
    press(g, a)
    expect(a.alive).toBe(false)
    run(g, 5) // a dead player is not respawned mid-freeze: it waits for the restart
    expect(a.alive).toBe(false)
    g.startRound()
    expect(a.alive).toBe(true)
    expect(a.suicided).toBe(false)
  })

  it('the command is an edge: holding it kills once, a release and re-press after the cooldown kills again', () => {
    const { g, a } = mk()
    press(g, a)
    expect(selfKills(press(g, a))).toEqual([])
    expect(a.deaths).toBe(1)
    revive(a)
    press(g, a, false)
    run(g, TICK_RATE)
    press(g, a)
    expect(a.alive).toBe(false)
  })

  it('cooldown: an attempt before 100 ticks after the last attempt is ignored; at exactly +100 it passes', () => {
    const { g, a } = mk()
    const t0 = g.tick + 1
    press(g, a) // attempt at t0: kills
    revive(a)
    press(g, a, false)
    while (g.tick < t0 + TICK_RATE - 3) g.step()
    press(g, a) // tick t0 + 98: ignored
    expect(a.alive).toBe(true)
    press(g, a, false) // t0 + 99
    expect(g.tick).toBe(t0 + TICK_RATE - 1)
    press(g, a) // t0 + 100: passes
    expect(g.tick).toBe(t0 + TICK_RATE)
    expect(a.alive).toBe(false)
  })

  it('an ignored attempt does not re-arm the cooldown (measured from the last accepted attempt)', () => {
    const { g, a } = mk()
    const t0 = g.tick + 1
    press(g, a)
    revive(a)
    press(g, a, false)
    while (g.tick < t0 + 50) g.step()
    press(g, a) // ignored at t0 + 51
    press(g, a, false)
    while (g.tick < t0 + TICK_RATE - 1) g.step()
    press(g, a) // t0 + 100: would be refused if the ignored attempt had re-armed it
    expect(a.alive).toBe(false)
  })

  it('a dead player is refused but the attempt still arms the cooldown (Kill refuses after the time gate)', () => {
    const { g, a } = mk()
    const t0 = g.tick + 1
    press(g, a) // dies at t0
    press(g, a, false)
    while (g.tick < t0 + 100) g.step() // quiet ticks, no attempt (to t0 + 100)
    press(g, a) // t0 + 101: dead -> Kill refuses, but the time gate passed so the cooldown re-arms to t0 + 201
    expect(a.deaths).toBe(1)
    expect(a.kills).toBe(-1)
    revive(a)
    press(g, a, false)
    while (g.tick < t0 + 180) g.step()
    press(g, a) // t0 + 181: inside the re-armed window
    expect(a.alive).toBe(true)
    press(g, a, false)
    while (g.tick < t0 + 200) g.step()
    press(g, a) // t0 + 201: passes
    expect(a.alive).toBe(false)
  })

  it('suicide of the last living teammate ends the round for the other team', () => {
    const { g, a, b } = mk()
    press(g, a)
    run(g, 2)
    expect(g.phase).toBe('dwell')
    expect(g.roundWinner).toBe('CT')
    expect(b.alive).toBe(true)
  })

  it('a command held down across the cooldown does not kill again: it needs a fresh press', () => {
    const { g, a } = mk()
    press(g, a)
    revive(a)
    for (let i = 0; i < TICK_RATE + 20; i++) press(g, a) // never released
    expect(a.alive).toBe(true)
  })

  it('the death takes the normal path: the held gun drops as a weapon box', () => {
    const { g, a } = mk()
    expect(g.boxes).toHaveLength(0)
    press(g, a)
    expect(g.boxes).toHaveLength(1)
  })
})
