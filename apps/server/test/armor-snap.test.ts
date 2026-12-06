import { describe, expect, it } from 'vitest'
import type { ServerMsg } from '@duztech/protocol'
import { Room } from '@duztech/room'

// Armor is stored as a float and the snapshot floors it for display (issue #30; rig reads it truncated).
function liveRoom() {
  const room = new Room('TEST', 5)
  const msgs: ServerMsg[] = []
  const id = room.join('Armored', { send: (m) => msgs.push(m) }) as number
  room.setTeamMax(1)
  room.setTeam(id, 'CT')
  for (let i = 0; i < 1500 && room.game.phase !== 'live'; i++) room.tick()
  const me = room.game.players.get(id)
  if (!me?.alive) throw new Error('not live')
  return { room, msgs, me, id }
}

describe('snapshot armor floor (#30)', () => {
  it.each([
    [98.575, 98],
    [95.3515, 95],
    [99.9999, 99],
    [100, 100],
  ])('stored armor %f snapshots as %i, stored value untouched', (stored, shown) => {
    const { room, msgs, me, id } = liveRoom()
    msgs.length = 0
    me.armor = stored
    for (let i = 0; i < 10; i++) room.tick()
    const last = msgs.filter((m): m is Extract<ServerMsg, { t: 'snap' }> => m.t === 'snap').pop()
    expect(last?.players.find((p) => p.id === id)?.armor).toBe(shown)
    expect(me.armor).toBe(stored)
  })
})
