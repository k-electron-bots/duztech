import type { Cmd } from '@duztech/protocol'
import { CmdSchema } from '@duztech/protocol'
import { describe, expect, it } from 'vitest'
import { Room } from '../src/room'

// Swim up/down wiring: the wire cmd's `up` survives the schema and reaches the sim cmd through Room.pushInput.
const cmd = (up: number): Cmd => ({
  seq: 1,
  forward: 0,
  side: 0,
  up,
  jump: false,
  duck: false,
  walk: false,
  yaw: 0,
  pitch: 0,
  fire: false,
  reload: false,
  scope: false,
  flashlight: false,
  slot: 0,
  viewTick: 0,
})

describe('room forwards the swim up/down axis', () => {
  it('the schema keeps up and rejects out-of-range values', () => {
    expect(CmdSchema.parse(cmd(-1)).up).toBe(-1)
    expect(CmdSchema.safeParse(cmd(2)).success).toBe(false)
  })
  it('up reaches the player input cmd', () => {
    const room = new Room('BCDFG', 7, () => 0)
    const id = room.join('a', { send() {} }) as number
    room.setTeamMax(1)
    room.setTeam(id, 'T')
    room.pushInput(id, [cmd(1)])
    room.tick()
    expect(room.game.players.get(id)?.input.cmd.up).toBe(1)
  })
})
