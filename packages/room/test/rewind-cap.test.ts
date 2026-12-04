import { describe, expect, it } from 'vitest'
import { Room } from '../src/room'

// Spec 009 S3, rows 1.72/1.73 [R]/[U]. Literal pins on the per-seat rewind cap:
// ceil(rtt/10) + 10 (interp) + 3 (slack), at most 60 ticks, 16 until the first pong.
const capFor = (rtt: number | null): number => {
  let now = 0
  let nonce = 0
  const room = new Room('BCDFG', 7, () => now)
  const id = room.join('a', {
    send(m: { t: string; n?: number }) {
      if (m.t === 'sping') nonce = m.n as number
    },
  }) as number
  if (rtt !== null) {
    room.pingSeat(id)
    now = rtt
    room.pong(id, nonce)
  }
  return room.rewindCap(id)
}

describe('Room.rewindCap', () => {
  it('is 16 ticks before the first pong', () => expect(capFor(null)).toBe(16))
  it('RTT 0 gives 13', () => expect(capFor(0)).toBe(13))
  it('RTT 1 rounds up to 14', () => expect(capFor(1)).toBe(14))
  it('RTT 10 gives 14, RTT 11 gives 15', () => {
    expect(capFor(10)).toBe(14)
    expect(capFor(11)).toBe(15)
  })
  it('RTT 470 reaches the 60 tick window, 460 is 59, 471 stays 60', () => {
    expect(capFor(460)).toBe(59)
    expect(capFor(470)).toBe(60)
    expect(capFor(471)).toBe(60)
    expect(capFor(5000)).toBe(60)
  })
})

// Room.tick feeds the cap to the sim (room.ts, maxRewindTicks). End to end: the shot is judged at tick - cap.
// Target stands at P1 up to cap+1 ticks ago, at P2 for the last cap ticks, at P3 on the shot tick.
const Y0 = -500
const P = { P1: Y0 - 60, P2: Y0, P3: Y0 + 60 }
function shotHits(rtt: number | null, claimAge: number, cap: number, aim: keyof typeof P): boolean {
  let nonce = 0
  const room = new Room('BCDFG', 7, () => 0)
  const conn = () => ({
    send(m: { t: string; n?: number }) {
      if (m.t === 'sping') nonce = m.n as number
    },
  })
  const tid = room.join('t', conn()) as number
  const sid = room.join('s', conn()) as number
  room.setTeam(tid, 'T')
  room.setTeam(sid, 'CT')
  for (let i = 0; i < 3000 && room.game.phase === 'freeze'; i++) room.tick()
  for (let i = 0; i < 80; i++) room.tick()
  const g = room.game
  const t = g.players.get(tid) as NonNullable<ReturnType<typeof g.players.get>>
  const s = g.players.get(sid) as NonNullable<ReturnType<typeof g.players.get>>
  if (rtt !== null) {
    room.pingSeat(sid)
    room.pong(sid, nonce)
  }
  t.health = 100000
  s.move.pos = [-1450, Y0, -64]
  const S = g.tick + 40
  const place = (tick: number) => {
    const y = tick <= S - cap - 1 ? P.P1 : tick < S ? P.P2 : P.P3
    t.move.pos = [-1500, y, -64]
    t.move.vel = [0, 0, 0]
  }
  while (g.tick + 1 < S) {
    place(g.tick + 1)
    room.tick()
  }
  place(S)
  const e = g.eyePos(s)
  const dx = -1500 - e[0]
  const dy = P[aim] - e[1]
  const dz = -64 + 50 - e[2]
  room.pushInput(sid, [
    {
      seq: 1000,
      forward: 0,
      side: 0,
      jump: false,
      duck: false,
      walk: false,
      yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
      pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
      fire: true,
      reload: false,
      scope: false,
      slot: 0,
      viewTick: S - claimAge,
    },
  ])
  room.tick()
  return room.game.tick === S && t.health < 100000
}

describe('the cap reaches the shot (room.ts feeds maxRewindTicks)', () => {
  it('RTT 0 (cap 13): a claim 14 ticks old is judged at tick-13 (P2), not tick-14 (P1)', () => {
    expect(shotHits(0, 14, 13, 'P2')).toBe(true)
    expect(shotHits(0, 14, 13, 'P1')).toBe(false)
  })
  it('unmeasured (cap 16): a claim 17 ticks old is judged at tick-16 (P2), not tick-17 (P1)', () => {
    expect(shotHits(null, 17, 16, 'P2')).toBe(true)
    expect(shotHits(null, 17, 16, 'P1')).toBe(false)
  })
  it('a claim inside the cap is honoured: RTT 0, claim 5 ticks old judges at P2', () => {
    expect(shotHits(0, 5, 13, 'P2')).toBe(true)
  })
})
