import type { NetEvent, PlayerSnap, ServerMsg } from '@duztech/protocol'
import { describe, expect, it } from 'vitest'
import { MatchLogger, type MatchMeta } from '../src/logger'

type Snap = Extract<ServerMsg, { t: 'snap' }>
const meta: MatchMeta = {
  game: 'duztech',
  obsVersion: 3,
  tickHz: 100,
  decisionHz: 20,
  cmdsPerMessage: 5,
  latency: 'zero',
  clock: 'virtual 10 ms/tick',
  floodGuard: 'off',
  loadout: 'default',
  seed: 1,
  policies: ['p0'],
}
const pl = (id: number, x: number, vx = 0): PlayerSnap =>
  ({ id, team: id % 2 ? 'CT' : 'T', alive: true, pos: [x, 0, 0], vel: [vx, 0, 0] }) as PlayerSnap
const snap = (tick: number, events: NetEvent[], o: Partial<Snap> = {}): Snap => ({
  t: 'snap',
  tick,
  ack: 0,
  players: [pl(0, 0, 200), pl(1, 300, 100)],
  pickups: [],
  boxes: [],
  score: { T: 0, CT: 0 },
  events,
  roundWinner: null,
  freezeUntil: 600,
  waiting: false,
  ...o,
})

describe('MatchLogger', () => {
  it('builds round, kill and speed aggregates, counting an event once across seats', () => {
    const l = new MatchLogger(meta, () => 'p0')
    l.snap(snap(600, []))
    l.noteContact(650)
    const shot: NetEvent = { t: 'shot', id: 0, from: [0, 0, 0], ends: [] }
    l.snap(
      snap(700, [
        shot,
        shot,
        { t: 'hit', id: 0, target: 1, group: 'head', dmg: 100, killed: true },
      ]),
    )
    l.snap(snap(702, [shot])) // different tick (702 vs 700): counted as a new shot. The duplicate shot at 700 is deduped by tick+content
    const kill: NetEvent = { t: 'kill', killer: 0, victim: 1, weapon: 'usp', headshot: true }
    l.snap(snap(705, [kill]))
    l.snap(snap(900, [{ t: 'roundEnd', winner: 'T' }], { roundWinner: 'T' }))
    const r = l.result()
    expect(r.rounds).toEqual([{ winner: 'T', lengthTicks: 300, firstContactTicks: 50 }])
    expect(r.kills).toEqual([{ dist2d: 300, shotsToKill: 2, hitgroup: 'head', weapon: 'usp' }])
    expect(r.policies.p0).toEqual({ kills: 1, deaths: 1, selfDeaths: 0 })
    expect(r.speeds.length).toBe(2)
    expect(r.meta.latency).toBe('zero')
    expect(JSON.stringify(r).length).toBeLessThan(10_000)
  })

  it('counts a self or world death as a death and a self death, never as a kill', () => {
    const l = new MatchLogger(meta, () => 'p0')
    l.snap(snap(700, [{ t: 'kill', killer: 1, victim: 1, weapon: 'world', headshot: false }]))
    const r = l.result()
    expect(r.kills).toEqual([])
    expect(r.policies.p0).toEqual({ kills: 0, deaths: 1, selfDeaths: 1 })
  })

  it('reports a still-running round as open ticks instead of dropping it silently', () => {
    const l = new MatchLogger(meta, () => 'p0')
    l.snap(snap(600, []))
    l.snap(snap(1600, []))
    const r = l.result()
    expect(r.rounds).toEqual([])
    expect(r.openRoundTicks).toBe(1000)
  })

  it('trimming the dedup memory never re-counts an event of the same tick', () => {
    const l = new MatchLogger(meta, () => 'p0')
    const shot: NetEvent = { t: 'shot', id: 0, from: [0, 0, 0], ends: [] }
    for (let t = 0; t < 25000; t++)
      l.snap(snap(1000 + t, [{ ...shot, id: 0, from: [t, 0, 0] } as NetEvent]))
    const last = 1000 + 24999
    l.snap(snap(last, [{ ...shot, from: [24999, 0, 0] } as NetEvent])) // same event, another seat
    l.snap(
      snap(1000 + 25000, [{ t: 'kill', killer: 0, victim: 1, weapon: 'usp', headshot: false }]),
    )
    expect(l.result().kills[0]?.shotsToKill).toBe(25000)
  })
})
