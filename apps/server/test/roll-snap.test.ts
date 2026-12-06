import { describe, expect, it } from 'vitest'
import type { ServerMsg } from '@duztech/protocol'
import { Room } from '@duztech/room'
import { newPlayerMove } from '@duztech/sim'

// Landing roll through the real Room tick and snapshot (no websocket): the client camera reads punchRoll from here.
function liveRoom() {
  const room = new Room('TEST', 5)
  const msgs: ServerMsg[] = []
  const id = room.join('Roller', { send: (m) => msgs.push(m) }) as number
  room.setTeamMax(1)
  room.setTeam(id, 'CT')
  for (let i = 0; i < 1500 && !(room.game.phase === 'live'); i++) room.tick()
  const me = room.game.players.get(id)
  if (!me?.alive) throw new Error('not live')
  return { room, msgs, me, id }
}
const snaps = (msgs: ServerMsg[]) =>
  msgs.filter((m): m is Extract<ServerMsg, { t: 'snap' }> => m.t === 'snap')

describe('landing roll snapshot seam (#23)', () => {
  it('snapshots carry punchRoll = fallVelocity x 0.013 after a real landing, decaying to 0, with pitch and yaw untouched', () => {
    const { room, msgs, me, id } = liveRoom()
    msgs.length = 0
    me.move = newPlayerMove([-2300, -416, -64 + 464])
    let impact = 0
    for (let i = 0; i < 400; i++) {
      room.tick()
      if (!impact && me.move.landed > 0) impact = me.move.landed
    }
    const mine = snaps(msgs)
      .map((m) => m.players.find((p) => p.id === id))
      .filter((p) => p !== undefined)
    expect(impact).toBeGreaterThan(780)
    const peak = Math.max(...mine.map((p) => p.punchRoll))
    // snapshots are every 5th tick, so the peak seen is the landing value decayed by at most 4 ticks
    expect(peak).toBeGreaterThan(impact * 0.013 * 0.75)
    expect(peak).toBeLessThanOrEqual(impact * 0.013 + 1e-9)
    expect(mine[mine.length - 1]?.punchRoll).toBeCloseTo(0, 6)
    expect(mine.every((p) => p.punchPitch === 0 && p.punchYaw === 0)).toBe(true)
  })

  it('a landing under 296 u/s leaves the snapshot roll at 0', () => {
    const { room, msgs, me, id } = liveRoom()
    msgs.length = 0
    me.move = newPlayerMove([-2300, -416, -64 + 30])
    for (let i = 0; i < 200; i++) room.tick()
    const mine = snaps(msgs).map((m) => m.players.find((p) => p.id === id))
    expect(mine.length).toBeGreaterThan(5)
    expect(mine.every((p) => p?.punchRoll === 0)).toBe(true)
  })
})
