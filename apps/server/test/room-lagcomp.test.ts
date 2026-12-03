import { Room } from '@duztech/room'
import type { ServerMsg } from '@duztech/protocol'
import { describe, expect, it } from 'vitest'

// #52 review: viewTick is client-claimed, so the rewind cap comes from a SERVER-measured RTT:
// cap = min(60, ceil(rttMs / 10) + 10 interp + 3 slack); before the first measurement the old 16-tick window.
const setup = () => {
  let clock = 1000
  const sent: ServerMsg[] = []
  const room = new Room('LAGC', 1, () => clock)
  const id = room.join('a', { send: (m) => sent.push(m) }) as number
  const rtt = (ms: number) => {
    room.pingSeat(id)
    const ping = [...sent].reverse().find((m) => m.t === 'sping')
    if (!ping || ping.t !== 'sping') throw new Error('no ping sent')
    clock += ms
    room.pong(id, ping.n)
  }
  return { room, id, rtt, advance: (ms: number) => (clock += ms), sent }
}

describe('server-measured rewind cap (#52)', () => {
  it('before any pong the cap is the old 16 ticks', () => {
    const { room, id } = setup()
    expect(room.rewindCap(id)).toBe(16)
  })

  it('100 ms RTT -> 10 + 10 interp + 3 slack = 23 ticks', () => {
    const { room, id, rtt } = setup()
    rtt(100)
    expect(room.rewindCap(id)).toBe(23)
  })

  it('boundary: 470 ms -> 60, 480 ms -> still 60 (never above the window)', () => {
    const a = setup()
    a.rtt(470)
    expect(a.room.rewindCap(a.id)).toBe(60)
    const b = setup()
    b.rtt(480)
    expect(b.room.rewindCap(b.id)).toBe(60)
    const c = setup()
    c.rtt(460)
    expect(c.room.rewindCap(c.id)).toBe(59)
  })

  it('a pong with the wrong nonce, or a replayed one, is ignored', () => {
    const { room, id, advance } = setup()
    room.pingSeat(id)
    advance(100)
    room.pong(id, 999999)
    expect(room.rewindCap(id)).toBe(16)
  })

  it('a pong cannot be answered twice (second reply does not change the cap)', () => {
    const { room, id, sent, advance } = setup()
    room.pingSeat(id)
    const ping = sent.find((m) => m.t === 'sping')
    if (!ping || ping.t !== 'sping') throw new Error('no ping')
    advance(100)
    room.pong(id, ping.n)
    advance(300)
    room.pong(id, ping.n)
    expect(room.rewindCap(id)).toBe(23)
  })

  it('the cap is pushed to the player each tick so the sim clamps the claimed viewTick', () => {
    const { room, id, rtt } = setup()
    room.setTeam(id, 'T')
    rtt(100)
    room.setBots(1)
    room.tick()
    expect(room.game.players.get(id)?.maxRewindTicks).toBe(23)
  })
})
