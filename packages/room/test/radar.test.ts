import type { NetEvent, ServerMsg } from '@duztech/protocol'
import { describe, expect, it } from 'vitest'
import { Room } from '../src/room'

// Row 1.92, room seam: a radar event reaches only living seats on the subject's team, never
// the subject itself, never an enemy seat, never a dead seat. [R] player.cpp radar block sends to
// OTHER LIVING players of the SAME team.
type Snap = Extract<ServerMsg, { t: 'snap' }>
const setup = () => {
  const got = new Map<number, NetEvent[]>()
  const seat = (name: string) => {
    let id = 0
    const conn = {
      send(m: ServerMsg) {
        if (m.t === 'snap') got.set(id, [...(got.get(id) ?? []), ...m.events])
      },
    }
    id = room.join(name, conn) as number
    return id
  }
  const room = new Room('RDRTS', 5, () => 0)
  const t1 = seat('t1')
  const t2 = seat('t2')
  const c1 = seat('c1')
  room.setBots(2)
  room.setTeam(t1, 'T')
  room.setTeam(t2, 'T')
  room.setTeam(c1, 'CT')
  return { room, got, t1, t2, c1 }
}
const radar = (evs: NetEvent[] | undefined) =>
  (evs ?? []).filter((e): e is Extract<NetEvent, { t: 'radar' }> => e.t === 'radar')
const run = (room: Room, ticks: number) => {
  for (let i = 0; i < ticks; i++) room.tick()
}

describe('radar delivery (row 1.92)', () => {
  it('a T seat gets radar for its living T teammates (humans and bots) and never for CT', () => {
    const { room, got, t1, t2 } = setup()
    run(room, 30)
    const mine = radar(got.get(t1))
    expect(mine.length).toBeGreaterThan(0)
    expect(mine.every((e) => e.team === 'T')).toBe(true)
    const subjects = new Set(mine.map((e) => e.id))
    expect(subjects.has(t2)).toBe(true)
    expect(subjects.has(t1)).toBe(false) // no self echo
    for (const id of subjects) expect(room.game.players.get(id)?.team).toBe('T')
  })

  it('the CT seat never receives a radar event naming a T player (no enemy leak)', () => {
    const { room, got, c1 } = setup()
    run(room, 30)
    const evs = radar(got.get(c1))
    expect(evs.length).toBeGreaterThan(0)
    for (const e of evs) expect(room.game.players.get(e.id)?.team).toBe('CT')
  })

  it('a dead seat receives no radar events', () => {
    const { room, got, t1 } = setup()
    run(room, 30)
    const before = radar(got.get(t1)).length
    const p = room.game.players.get(t1)
    if (!p) throw new Error('no player')
    p.alive = false
    p.health = 0
    p.suicided = true
    const mate = [...room.game.players.values()].find(
      (q) => q.team === 'T' && q.id !== t1 && q.alive,
    )
    if (!mate) throw new Error('no living teammate')
    for (let i = 0; i < 300; i++) {
      mate.move.pos[0] += 100 // far over the 64 u tolerance every fire
      room.tick()
    }
    expect(radar(got.get(t1)).length).toBe(before)
  })
})
