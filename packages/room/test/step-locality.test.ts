import type { NetEvent, ServerMsg } from '@duztech/protocol'
import { describe, expect, it } from 'vitest'
import { Room } from '../src/room'

// Row 1.51, room seam: the server delivers step events only to seats within STEP_HEAR_RANGE
// (1250 u, a replica recipient policy derived from the source attenuation: [R] ATTN_NORM 0.8
// over the 1000 u nominal clip distance; the STOCK recipient cutoff itself is not measured).
// The filter reads BROADCAST-TIME positions, so this pin records the actual 3D distances at
// each broadcast instead of trusting the placement coordinates: a sampled boundary, not an
// exact one.
type Step = Extract<NetEvent, { t: 'step' }>

const setup = () => {
  const snaps = new Map<number, { tick: number; events: NetEvent[] }[]>()
  const seat = (name: string) => {
    let id = 0
    const conn = {
      send(m: ServerMsg) {
        if (m.t === 'snap') {
          const list = snaps.get(id) ?? []
          list.push({ tick: m.tick, events: m.events })
          snaps.set(id, list)
        }
      },
    }
    id = room.join(name, conn) as number
    return id
  }
  const room = new Room('STLOC', 5, () => 0)
  const runner = seat('runner')
  const near = seat('near')
  const far = seat('far')
  room.setTeamMax(2)
  room.setTeam(runner, 'T')
  room.setTeam(near, 'CT')
  room.setTeam(far, 'CT')
  room.game.awaitingStart = false
  const g = room.game
  const pr = g.players.get(runner)
  const pn = g.players.get(near)
  const pf = g.players.get(far)
  if (!pr || !pn || !pf) throw new Error('x')
  // Round start resets positions, so warm up first, then place.
  for (let i = 0; i < 80; i++) room.tick()
  pr.move.pos = [-2300, -416, -64]
  pn.move.pos = [-2300 + 1246, -416, -64]
  pf.move.pos = [-2300 + 1254, -416, -64]
  // Record the actual 3D distances at every broadcast (the filter's real inputs).
  const broadcasts: { tick: number; nearDist: number; farDist: number }[] = []
  const orig = (room as unknown as { broadcast: () => void }).broadcast.bind(room)
  ;(room as unknown as { broadcast: () => void }).broadcast = () => {
    broadcasts.push({
      tick: g.tick,
      nearDist: Math.hypot(
        pr.move.pos[0] - pn.move.pos[0],
        pr.move.pos[1] - pn.move.pos[1],
        pr.move.pos[2] - pn.move.pos[2],
      ),
      farDist: Math.hypot(
        pr.move.pos[0] - pf.move.pos[0],
        pr.move.pos[1] - pf.move.pos[1],
        pr.move.pos[2] - pf.move.pos[2],
      ),
    })
    orig()
  }
  return { room, snaps, runner, near, far, pr, broadcasts }
}

const stepsFor = (evs: NetEvent[], id: number) =>
  evs.filter((e): e is Step => e.t === 'step' && e.id === id)

describe('step event locality (row 1.51, STEP_HEAR_RANGE 1250)', () => {
  it('same snapshot: the 1246 u seat gets the step, the 1254 u seat does not; distances recorded', () => {
    const { room, snaps, runner, near, far, pr, broadcasts } = setup()
    // Pin a fixed running speed at a fixed position each tick (the step rule keys on speed and
    // onGround, not displacement); the runner also fires away from the listeners so the far
    // seat provably receives other, unfiltered events (positive control).
    for (let i = 0; i < 120; i++) {
      pr.move.pos = [-2300, -416, -64]
      pr.move.vel = [250, 0, 0]
      pr.move.onGround = true
      const s = room.game.players.get(runner)
      if (s)
        s.input = {
          ...s.input,
          fire: i % 40 === 0,
          cmd: { ...s.input.cmd, yaw: 180, pitch: 0 },
        }
      room.tick()
    }
    // Find one snapshot carrying a runner step on the near seat.
    const nearSnaps = snaps.get(near) ?? []
    const hit = nearSnaps.find((s) => stepsFor(s.events, runner).length > 0)
    if (!hit) throw new Error('no runner step on the near seat')
    // Same snapshot on the far seat: no runner step, but other content DID arrive (the seat is
    // live and the snap was delivered).
    const farSnap = (snaps.get(far) ?? []).find((s) => s.tick === hit.tick)
    if (!farSnap) throw new Error('far seat missed the whole snapshot')
    expect(stepsFor(farSnap.events, runner)).toHaveLength(0)
    expect(farSnap.events.length).toBeGreaterThan(0) // positive control: delivery channel alive
    // The filter's actual inputs at that broadcast, recorded, not assumed from placement.
    const b = broadcasts.find((x) => x.tick === hit.tick)
    if (!b) throw new Error('no broadcast record')
    expect(b.nearDist).toBeLessThanOrEqual(1250)
    expect(b.farDist).toBeGreaterThan(1250)
    // The runner's own seat is the same filter at distance zero, not an exception.
    const own = (snaps.get(runner) ?? []).find((s) => s.tick === hit.tick)
    if (!own) throw new Error('runner missed its own snapshot')
    expect(stepsFor(own.events, runner).length).toBeGreaterThan(0)
  })
})
