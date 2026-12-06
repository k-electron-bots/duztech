import { describe, expect, it } from 'vitest'
import type { ServerMsg } from '@duztech/protocol'
import { Room } from '@duztech/room'
import { currentSpread, weapon } from '@duztech/sim'

// #53: the snapshot carries the sim's real shot cone so the client crosshair tracks it.
function live() {
  const room = new Room('SPRD', 5)
  const msgs: ServerMsg[] = []
  const id = room.join('S', { send: (m) => msgs.push(m) }) as number
  room.setTeamMax(1)
  room.setTeam(id, 'CT')
  for (let i = 0; i < 1500 && room.game.phase !== 'live'; i++) room.tick()
  const me = room.game.players.get(id)
  if (!me?.alive) throw new Error('not live')
  const snap = () => {
    msgs.length = 0
    room.tick()
    for (let i = 0; i < 10 && !msgs.some((m) => m.t === 'snap'); i++) room.tick()
    const s = msgs.filter((m): m is Extract<ServerMsg, { t: 'snap' }> => m.t === 'snap').pop()
    return s?.players.find((p) => p.id === id)?.spread
  }
  return { room, me, snap }
}

describe('snapshot spread (#53)', () => {
  it('equals the sim currentSpread for the held gun and state', () => {
    const { me, snap } = live()
    me.move.vel = [0, 0, 0]
    me.move.onGround = true
    const g = me.guns[me.slot]
    if (!g) throw new Error('no gun')
    const s = snap()
    expect(s).toBeCloseTo(
      currentSpread(weapon(g.weaponId), g, { speed2d: 0, onGround: true, ducked: me.move.ducked }),
      6,
    )
  })

  it('is wider in the air than standing, and 0 for the knife', () => {
    const { me, snap } = live()
    const g = me.guns[me.slot]
    if (!g) throw new Error('no gun')
    const stand = currentSpread(weapon(g.weaponId), g, {
      speed2d: 0,
      onGround: true,
      ducked: false,
    })
    const air = currentSpread(weapon(g.weaponId), g, { speed2d: 0, onGround: false, ducked: false })
    expect(air).toBeGreaterThan(stand)
    me.slot = 3
    expect(snap()).toBe(0)
  })
})
