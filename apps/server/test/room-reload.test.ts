import { Room } from '@duztech/room'
import type { Cmd } from '@duztech/protocol'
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

describe('room input handling', () => {
  it('a reload press completes after the reload time, even after a long input stall', () => {
    const room = new Room('TESTX', 1)
    const id = room.join('a', { send: () => {} } as never) as number
    const p = room.game.players.get(id)
    room.tick()
    const gun = p?.guns[p.slot]
    if (!p || !gun) throw new Error('no player or gun')
    gun.ammo = gun.ammo - 1
    const full = gun.ammo + 1
    // 60 queued commands arrive at once (stall), with the reload press near the start
    const cmds = Array.from({ length: 60 }, (_, i) => cmd(i + 1, { reload: i === 3 }))
    room.pushInput(id, cmds)
    for (let t = 0; t < 400; t++) room.tick()
    expect(gun.ammo).toBe(full)
  })
})
