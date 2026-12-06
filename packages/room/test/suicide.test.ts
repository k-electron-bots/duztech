import type { Cmd } from '@duztech/protocol'
import { describe, expect, it } from 'vitest'
import { Room } from '../src/room'

// Row 1.163 end to end: a wire Cmd with suicide set reaches the sim through Room.pushInput and Room.tick.
const cmd = (seq: number, suicide?: boolean): Cmd => ({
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
  suicide,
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

describe('room forwards the suicide command', () => {
  it('a cmd with suicide set kills the player (frags -1, deaths +1)', () => {
    const { room, id } = setup()
    room.pushInput(id, [cmd(1, true)])
    room.tick()
    const p = room.game.players.get(id)
    expect(p?.alive).toBe(false)
    expect(p?.kills).toBe(-1)
    expect(p?.deaths).toBe(1)
  })

  it('a cmd that omits the field (older client) does nothing', () => {
    const { room, id } = setup()
    room.pushInput(id, [cmd(1)])
    room.tick()
    expect(room.game.players.get(id)?.alive).toBe(true)
  })
})

describe('queue merge', () => {
  it('suicide on a dropped cmd still reaches the sim (merged like drop/flashlight)', () => {
    const { room, id } = setup()
    const cmds = [cmd(1, true)]
    for (let seq = 2; seq <= 45; seq++) cmds.push(cmd(seq))
    room.pushInput(id, cmds)
    room.tick()
    expect(room.game.players.get(id)?.alive).toBe(false)
  })
})
