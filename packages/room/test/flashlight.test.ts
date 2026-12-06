import type { Cmd } from '@duztech/protocol'
import { describe, expect, it } from 'vitest'
import { Room } from '../src/room'

// Row 1.129 end to end: a wire Cmd with flashlight set reaches the sim through Room.pushInput and
// Room.tick; the toggle is a no-op while mp_flashlight is 0 (the reference default).
const cmd = (seq: number, flashlight: boolean): Cmd => ({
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
  flashlight,
  slot: 0,
  viewTick: 0,
})

const setup = () => {
  const room = new Room('BCDFG', 7, () => 0)
  const id = room.join('a', { send() {} }) as number
  room.setTeamMax(1)
  room.setTeam(id, 'T')
  for (let i = 0; i < 400 && room.game.phase === 'freeze'; i++) room.tick()
  return { room, id }
}

describe('room forwards the flashlight command', () => {
  it('with mp_flashlight 1 the press reaches the player and turns the light on', () => {
    const { room, id } = setup()
    room.game.mpFlashlight = true
    room.pushInput(id, [cmd(1, true)])
    room.tick()
    expect(room.game.players.get(id)?.flashlight.on).toBe(true)
  })

  it('with the stock default (mp_flashlight 0) the same press does nothing', () => {
    const { room, id } = setup()
    expect(room.game.mpFlashlight).toBe(false)
    room.pushInput(id, [cmd(1, true)])
    room.tick()
    expect(room.game.players.get(id)?.flashlight.on).toBe(false)
  })
})
