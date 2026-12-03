import { Room } from '@duztech/room'
import type { Cmd, ServerMsg } from '@duztech/protocol'
import { describe, expect, it } from 'vitest'

const cmd = (seq: number, over: Partial<Cmd> = {}): Cmd => ({
  seq,
  forward: 0,
  side: 0,
  jump: false,
  duck: false,
  walk: false,
  yaw: 0,
  pitch: 0,
  fire: false,
  reload: false,
  scope: false,
  slot: 0,
  viewTick: 0,
  ...over,
})

describe('snapshot carries the silencer state for the first-person viewmodel (#16)', () => {
  it('silenced flips on the USP when the secondary attack toggles it, and flips back', () => {
    const room = new Room('TESTZ', 3)
    const msgs: ServerMsg[] = []
    const id = room.join('a', { send: (m: ServerMsg) => msgs.push(m) } as never) as number
    room.setTeam(id, 'CT') // CT spawns with the USP
    room.setBots(1)
    room.tick()
    room.game.freezeUntilTick = 0
    room.tick()
    const mine = () => {
      const snaps = msgs.filter((m): m is Extract<ServerMsg, { t: 'snap' }> => m.t === 'snap')
      return snaps[snaps.length - 1]?.players.find((p) => p.id === id)
    }
    for (let t = 0; t < 12; t++) room.tick()
    expect(mine()?.weapon).toBe('usp')
    expect(mine()?.silenced).toBe(false)
    // press-release-press-release: each rising edge toggles (3 s block between toggles)
    room.pushInput(id, [cmd(1, { scope: true }), cmd(2)])
    for (let t = 0; t < 12; t++) room.tick()
    expect(mine()?.silenced).toBe(true)
    for (let t = 0; t < 400; t++) room.tick()
    room.pushInput(id, [cmd(3, { scope: true }), cmd(4)])
    for (let t = 0; t < 12; t++) room.tick()
    expect(mine()?.silenced).toBe(false)
  })
})
