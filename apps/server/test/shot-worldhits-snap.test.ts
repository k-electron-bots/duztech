import { describe, expect, it } from 'vitest'
import type { ServerMsg } from '@duztech/protocol'
import { Room } from '@duztech/room'

// Issue #53 slice 6 (review): the shot event's worldHits survive the room's GameEvent -> NetEvent
// conversion and reach every seat.
const snaps = (ms: ServerMsg[]) =>
  ms.filter((m): m is Extract<ServerMsg, { t: 'snap' }> => m.t === 'snap')

describe('shot worldHits on the wire (#53 slice 6)', () => {
  it('a USP shot into statue A reaches the shooter and the other seat with one worldHit at the ray end', () => {
    const room = new Room('TESTW', 5)
    const aMsgs: ServerMsg[] = []
    const bMsgs: ServerMsg[] = []
    const a = room.join('A', { send: (m) => aMsgs.push(m) }) as number
    const b = room.join('B', { send: (m) => bMsgs.push(m) }) as number
    room.setTeam(a, 'T')
    room.setTeam(b, 'CT')
    for (let i = 0; i < 1500 && room.game.phase !== 'live'; i++) room.tick()
    const pb = room.game.players.get(b)
    if (!pb?.alive) throw new Error('not live')
    pb.move.pos = [-2400, -496, -64]
    for (let i = 0; i < 100; i++) room.tick() // settle position, deploy
    aMsgs.length = 0
    bMsgs.length = 0
    const cmd = (seq: number, fire: boolean) => ({
      seq,
      forward: 0,
      side: 0,
      jump: false,
      duck: false,
      walk: false,
      yaw: 0,
      pitch: 0,
      fire,
      reload: false,
      scope: false,
      slot: 2,
      viewTick: 0,
    })
    for (let i = 1; i <= 8; i++) {
      room.pushInput(b, [cmd(i, i === 2)])
      room.tick() // the snap carrying the shot event lands a few ticks after the fire tick
    }
    for (const ms of [bMsgs, aMsgs]) {
      const shot = snaps(ms)
        .flatMap((m) => m.events)
        .find((e) => e.t === 'shot')
      if (!shot || shot.t !== 'shot') throw new Error('no shot event')
      expect(shot.worldHits?.length).toBe(1)
      expect(shot.worldHits?.[0].at).toEqual(shot.ends[0])
    }
  })
})
