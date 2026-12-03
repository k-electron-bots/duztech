import { describe, expect, it } from 'vitest'
import type { ServerMsg } from '@duztech/protocol'
import { Room } from '@duztech/room'

// Row 1.41: the pain-compass origin goes to the victim only (the reference's damage message is
// victim-addressed). Non-victims receive the same hit event with `from` stripped.
const snaps = (ms: ServerMsg[]) =>
  ms.filter((m): m is Extract<ServerMsg, { t: 'snap' }> => m.t === 'snap')

describe('hit origin is victim-only (row 1.41)', () => {
  it('the victim sees `from`; other seats get the hit without it', () => {
    const room = new Room('TEST', 5)
    const aMsgs: ServerMsg[] = []
    const bMsgs: ServerMsg[] = []
    const a = room.join('A', { send: (m) => aMsgs.push(m) }) as number
    const b = room.join('B', { send: (m) => bMsgs.push(m) }) as number
    room.setTeam(a, 'T')
    room.setTeam(b, 'CT')
    for (let i = 0; i < 1500 && room.game.phase !== 'live'; i++) room.tick()
    const pa = room.game.players.get(a)
    const pb = room.game.players.get(b)
    if (!pa?.alive || !pb?.alive) throw new Error('not live')
    pa.move.pos = [-2350, -416, -64]
    pb.move.pos = [-2300, -416, -64] // 50u apart, open floor
    pb.health = 100000
    for (let i = 0; i < 100; i++) room.tick() // settle positions, deploy
    aMsgs.length = 0
    bMsgs.length = 0
    // b fires at a (due west, level aim) until a hit event shows
    let hits = 0
    for (let i = 0; i < 60 && hits === 0; i++) {
      room.pushInput(b, [
        {
          seq: i + 1,
          forward: 0,
          side: 0,
          jump: false,
          duck: false,
          walk: false,
          yaw: 180,
          pitch: 0,
          fire: i % 5 === 0,
          reload: false,
          scope: false,
          slot: 2,
          viewTick: 0,
        },
      ])
      room.tick()
      for (const m of snaps(aMsgs))
        for (const e of m.events) if (e.t === 'hit' && e.target === a) hits++
    }
    expect(hits).toBeGreaterThan(0)
    const victimHit = snaps(aMsgs)
      .flatMap((m) => m.events)
      .find((e) => e.t === 'hit' && e.target === a)
    expect((victimHit as { from?: number[] }).from).toBeDefined()
    const attackerHit = snaps(bMsgs)
      .flatMap((m) => m.events)
      .find((e) => e.t === 'hit' && e.target === a)
    expect(attackerHit).toBeDefined()
    expect('from' in (attackerHit as object)).toBe(false)
  })
})
