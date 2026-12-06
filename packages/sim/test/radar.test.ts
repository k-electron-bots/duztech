import { describe, expect, it } from 'vitest'
import {
  Game,
  type GameEvent,
  RADAR_PERIOD_TICKS,
  RADAR_TOLERANCE,
  newRadarState,
  radarStep,
} from '../src'
import { loadArena } from '../src/maps/arena'

// Row 1.92, sim seam. [R] player.cpp PostThink radar block: fires when time > next (strictly),
// then next = time + 1.0; at spawn next = time and lastOrigin = (0,0,0). On a fire a message goes
// out only if the origin moved >= 64 u (3D) from lastOrigin; lastOrigin is set on every fire.
const run = (
  s: ReturnType<typeof newRadarState>,
  from: number,
  to: number,
  pos: [number, number, number],
) => {
  const sent: { tick: number; pos: number[] }[] = []
  for (let t = from; t <= to; t++) {
    const r = radarStep(s, t, pos)
    if (r) sent.push({ tick: t, pos: r })
  }
  return sent
}

describe('radarStep (row 1.92)', () => {
  it('first fire is the tick after spawn (strict >), sent because the origin is far from (0,0,0)', () => {
    const s = newRadarState(10)
    expect(radarStep(s, 10, [500, 0, 0])).toBeNull()
    expect(radarStep(s, 11, [500, 0, 0])).toEqual([500, 0, 0])
  })

  it('a standing player is sent once, then silent: lastOrigin is updated on every fire', () => {
    const s = newRadarState(0)
    const sent = run(s, 1, 1000, [500, 200, 0])
    expect(sent.map((m) => m.tick)).toEqual([1])
  })

  it('fires every RADAR_PERIOD_TICKS (101: strictly greater than 1.0 s at 100 Hz)', () => {
    expect(RADAR_PERIOD_TICKS).toBe(101)
    const s = newRadarState(0)
    const fires: number[] = []
    for (let t = 1; t <= 400; t++) {
      // move 100 u every tick so every fire is far from the previous one
      if (radarStep(s, t, [t * 100, 0, 0])) fires.push(t)
    }
    expect(fires).toEqual([1, 102, 203, 304])
  })

  it('moves under the tolerance between fires send nothing, at or over it send', () => {
    expect(RADAR_TOLERANCE).toBe(64)
    const a = newRadarState(0)
    radarStep(a, 1, [500, 0, 0])
    expect(radarStep(a, 102, [563.9, 0, 0])).toBeNull()
    const b = newRadarState(0)
    radarStep(b, 1, [500, 0, 0])
    expect(radarStep(b, 102, [564, 0, 0])).toEqual([564, 0, 0])
  })

  it('the tolerance is 3D and compares to the last FIRE position, not the last sent one', () => {
    const s = newRadarState(0)
    radarStep(s, 1, [500, 0, 0]) // sent
    expect(radarStep(s, 102, [540, 0, 0])).toBeNull() // 40 u: not sent, but lastOrigin becomes 540
    expect(radarStep(s, 203, [580, 0, 0])).toBeNull() // 40 u from 540 (80 u from the last SENT one)
    const z = newRadarState(0)
    radarStep(z, 1, [500, 0, 0])
    expect(radarStep(z, 102, [500, 0, 64])).toEqual([500, 0, 64])
  })
})

describe('Game emits radar events (row 1.92)', () => {
  const map = loadArena()
  const setup = () => {
    const g = new Game(map, 3)
    g.awaitingStart = false
    const t1 = g.addPlayer(1, 't1', 'T')
    const t2 = g.addPlayer(2, 't2', 'T')
    const c1 = g.addPlayer(3, 'c1', 'CT')
    for (const p of [t1, t2, c1]) g.spawn(p)
    return { g, t1, t2, c1 }
  }

  it('every living player reports on the first tick after spawn', () => {
    const { g } = setup()
    const evs = g.step().filter((e) => e.t === 'radar')
    expect(evs.map((e) => (e.t === 'radar' ? e.id : 0)).sort()).toEqual([1, 2, 3])
    expect(g.step().filter((e) => e.t === 'radar')).toEqual([])
  })

  it('a dead player emits no radar event', () => {
    const { g, t2 } = setup()
    t2.alive = false
    t2.health = 0
    t2.suicided = true // sits out, no freeze respawn
    const evs = [...g.step(), ...g.step()].filter((e) => e.t === 'radar')
    expect(evs.some((e) => e.t === 'radar' && e.id === t2.id)).toBe(false)
    expect(evs.some((e) => e.t === 'radar' && e.id === 1)).toBe(true)
  })

  it('a respawn resets the radar block: the next tick reports again even for a player who did not move', () => {
    const { g, t1 } = setup()
    g.step() // first report
    for (let i = 0; i < 30; i++) g.step()
    expect(g.step().some((e) => e.t === 'radar' && e.id === t1.id)).toBe(false)
    g.spawn(t1)
    const evs = g.step().filter((e) => e.t === 'radar')
    expect(evs.some((e) => e.t === 'radar' && e.id === t1.id)).toBe(true)
  })

  it('events carry the subject team and origin', () => {
    const { g, t1, c1 } = setup()
    // The respawn is 25u above the floor (player.cpp:6231), so the player is still falling when the event fires: compare the event
    // origin with the position right after the step that emitted it (was: the position after two steps).
    const evs: GameEvent[] = []
    let posAtMine: number[] = []
    for (let i = 0; i < 2; i++) {
      const out = g.step().filter((e) => e.t === 'radar')
      if (out.some((e) => e.t === 'radar' && e.id === t1.id)) posAtMine = [...t1.move.pos]
      evs.push(...out)
    }
    const mine = evs.find((e) => e.t === 'radar' && e.id === t1.id)
    const theirs = evs.find((e) => e.t === 'radar' && e.id === c1.id)
    expect(mine).toEqual({ t: 'radar', id: t1.id, team: 'T', pos: posAtMine })
    expect(theirs).toMatchObject({ team: 'CT' })
  })
})
