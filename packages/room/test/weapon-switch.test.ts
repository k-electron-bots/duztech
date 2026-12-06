import type { Cmd } from '@duztech/protocol'
import { describe, expect, it } from 'vitest'
import { newGun } from '@duztech/sim'
import { Room } from '../src/room'

// Weapon switching end to end: lastinv and slot are one-shot commands, never repeated by a hold tick.
const cmd = (seq: number, patch: Partial<Cmd> = {}): Cmd => ({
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
  ...patch,
})

const setup = () => {
  const room = new Room('BCDFG', 7, () => 0)
  const id = room.join('a', { send() {} }) as number
  room.setTeamMax(1)
  room.setTeam(id, 'T')
  for (let i = 0; i < 400 && room.game.phase === 'freeze'; i++) room.tick()
  const p = room.game.players.get(id)
  if (!p) throw new Error('no player')
  p.guns[1] = newGun('m4a1')
  return { room, id, p }
}

describe('room: lastinv', () => {
  it('one lastinv cmd swaps weapons once; the hold ticks after it do not swap back', () => {
    const { room, id, p } = setup()
    room.pushInput(id, [cmd(1, { slot: 1 })])
    room.tick()
    expect(p.slot).toBe(1)
    room.pushInput(id, [cmd(2, { lastinv: true })])
    room.tick()
    expect(p.slot).toBe(2)
    for (let i = 0; i < 5; i++) room.tick() // no fresh cmd: hold ticks repeat the last cmd's state
    expect(p.slot).toBe(2)
  })

  it('a slot cmd is not re-triggered by hold ticks', () => {
    const { room, id, p } = setup()
    room.pushInput(id, [cmd(1, { slot: 1 })])
    room.tick()
    expect(p.slot).toBe(1)
    p.slot = 2 // switched by other means (e.g. a drop or lastinv path)
    for (let i = 0; i < 3; i++) room.tick() // hold ticks repeat cmd 1; its slot must not fire again
    expect(p.slot).toBe(2)
  })

  it('autoSwitch rides on the cmd and reaches the sim', () => {
    const { room, id, p } = setup()
    room.pushInput(id, [cmd(1, { autoSwitch: 0 })])
    room.tick()
    expect(p.input.autoSwitch).toBe(0)
  })
})
