import type { NetEvent, ServerMsg } from '@duztech/protocol'
import { describe, expect, it } from 'vitest'
import { Room } from '../src/room'
import type { PlayerInput } from '@duztech/sim'

// Row 1.41, room seam: the pain compass groups hits by the tick that PRODUCED them, because the
// reference emits one Damage message per victim per frame with the last inflictor's Center
// (basemonster.cpp:436-441, player.cpp:7785-7824). A snap batches up to SNAP_EVERY sim steps, so
// the broadcast snap tick is NOT the occurrence tick: two hits from adjacent steps share one
// snap. Victim-addressed hit events therefore carry an optional occurrence tick (`et`), stamped
// at the enqueue boundary from the Game.step that produced them. Old servers omit it; clients
// treat a missing et as "never collapse".
type Hit = Extract<NetEvent, { t: 'hit' }> & { et?: number }

const aimAt = (room: Room, from: number, to: number) => {
  const g = room.game
  const s = g.players.get(from)
  const t = g.players.get(to)
  if (!s || !t) throw new Error('x')
  const e = g.eyePos(s)
  const dx = t.move.pos[0] - e[0]
  const dy = t.move.pos[1] - e[1]
  const dz = t.move.pos[2] + 40 - e[2]
  return {
    yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
    pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
  }
}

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
  const room = new Room('ETTST', 5, () => 0)
  const a1 = seat('a1')
  const a2 = seat('a2')
  const v = seat('v')
  room.setTeamMax(2)
  room.setTeam(a1, 'T')
  room.setTeam(a2, 'T')
  room.setTeam(v, 'CT')
  room.game.awaitingStart = false
  const g = room.game
  const pa = g.players.get(a1)
  const pb = g.players.get(a2)
  const pv = g.players.get(v)
  if (!pa || !pb || !pv) throw new Error('x')
  // Round start resets positions and health, so warm up first, then place and arm.
  for (let i = 0; i < 80; i++) room.tick()
  pa.move.pos = [-2360, -416, -64]
  pb.move.pos = [-2240, -416, -64]
  pv.move.pos = [-2300, -416, -64]
  pv.health = 100000
  return { room, snaps, a1, a2, v }
}

const fire = (room: Room, id: number, at: number, on: boolean) => {
  const s = room.game.players.get(id)
  if (!s) throw new Error('x')
  const aim = aimAt(room, id, at)
  s.input = { ...s.input, fire: on, cmd: { ...s.input.cmd, ...aim } } as PlayerInput
}

const hitsOn = (evs: NetEvent[], v: number) =>
  evs.filter((e): e is Hit => e.t === 'hit' && e.target === v)

describe('hit occurrence tick at the room boundary (row 1.41)', () => {
  it('two hits from the SAME step carry one shared occurrence tick in the snap', () => {
    const { room, snaps, a1, a2, v } = setup()
    let found: Hit[] = []
    for (let i = 0; i < 600 && found.length < 2; i++) {
      fire(room, a1, v, i % 5 === 0)
      fire(room, a2, v, i % 5 === 0)
      room.tick()
      for (const s of snaps.get(v) ?? []) {
        const hs = s.events.filter((e): e is Hit => e.t === 'hit' && e.target === v)
        if (hs.length >= 2 && new Set(hs.map((h) => h.id)).size >= 2) found = hs
      }
    }
    expect(found.length).toBeGreaterThanOrEqual(2)
    const first = found[0]
    const sameStep = found.filter((h) => h.et === first.et)
    expect(first.et).toBeDefined()
    // The sim emits both events from one step (damage-direction-message.test.ts pins the
    // per-hit origins); same-step hits must share the occurrence tick.
    expect(sameStep.length).toBeGreaterThanOrEqual(2)
  })

  it('two hits from ADJACENT steps batched into one snap carry DISTINCT occurrence ticks', () => {
    const { room, snaps, a1, a2, v } = setup()
    // a1 may only fire on even call indices, a2 only on odd ones: their hits can never come
    // from the same step (hitscan lands on the step that processes the press).
    let pair: { snapTick: number; x: Hit; y: Hit } | undefined
    for (let i = 0; i < 1200 && !pair; i++) {
      fire(room, a1, v, i % 2 === 0)
      fire(room, a2, v, i % 2 === 1)
      room.tick()
      for (const s of snaps.get(v) ?? []) {
        const hs = hitsOn(s.events, v)
        const x = hs.find((h) => h.id === a1)
        const y = hs.find((h) => h.id === a2)
        if (x && y) pair = { snapTick: s.tick, x, y }
      }
    }
    expect(pair).toBeDefined()
    expect(pair!.x.et).toBeDefined()
    expect(pair!.y.et).toBeDefined()
    expect(pair!.x.et).not.toBe(pair!.y.et)
  })

  it('a hit event without an occurrence tick stays valid on the wire (old servers)', () => {
    // Backward compatibility: the field is optional; consumers must tolerate its absence.
    const legacy: Hit = { t: 'hit', id: 2, target: 1, group: 'chest', dmg: 20, killed: false }
    expect(legacy.et).toBeUndefined()
  })
})
