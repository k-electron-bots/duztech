import { Room } from '@duztech/room'
import { newGun } from '@duztech/sim'
import type { ServerMsg } from '@duztech/protocol'
import { describe, expect, it } from 'vitest'

describe('weapon boxes are replicated in snapshots (issue #44)', () => {
  it('a dropped weapon appears in the snap with its weapon id and position, and disappears when removed', () => {
    const room = new Room('BOXES', 1)
    const msgs: ServerMsg[] = []
    const id = room.join('a', { send: (m: ServerMsg) => msgs.push(m) } as never) as number
    room.setTeam(id, 'CT')
    room.setTeamMax(1)
    room.tick()
    room.game.freezeUntilTick = 0
    for (let t = 0; t < 10; t++) room.tick()
    const g = room.game
    const p = g.players.get(id)
    if (!p) throw new Error('no player')
    p.guns[1] = newGun('awp')
    ;(g as unknown as { dropWeapon(v: typeof p): void }).dropWeapon(p)
    for (let t = 0; t < 10; t++) room.tick()
    const last = () =>
      [...msgs].reverse().find((m) => m.t === 'snap') as Extract<ServerMsg, { t: 'snap' }>
    const boxes = last().boxes
    expect(boxes).toHaveLength(1)
    expect(boxes[0]?.weapon).toBe('awp')
    expect(boxes[0]?.pos).toHaveLength(3)
    g.boxes = []
    for (let t = 0; t < 10; t++) room.tick()
    expect(last().boxes).toEqual([])
  })
})
