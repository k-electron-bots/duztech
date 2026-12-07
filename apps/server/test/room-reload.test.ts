import { Room } from '@duztech/room'
import { loadArena, stepPlayer } from '@duztech/sim'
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
    room.setTeam(id, 'T')
    room.setTeamMax(1)
    room.tick() // the quota trickles in one bot per tick (row 1.174a); the CT bot lands next tick
    room.tick() // gate opens, freeze begins
    room.game.freezeUntilTick = 0
    const p = room.game.players.get(id)
    room.tick()
    const gun = p?.guns[p.slot]
    if (!p || !gun) throw new Error('no player or gun')
    for (let t = 0; t < 90; t++) room.tick() // past the 0.75 s deploy gate (issue #39)
    gun.ammo = gun.ammo - 1
    const full = gun.ammo + 1
    // 60 queued commands arrive at once (stall), with the reload press near the start
    const cmds = Array.from({ length: 60 }, (_, i) => cmd(i + 1, { reload: i === 3 }))
    room.pushInput(id, cmds)
    for (let t = 0; t < 400; t++) room.tick()
    expect(gun.ammo).toBe(full)
  })

  it('server position equals a replay of exactly the commands it received, whatever the arrival gaps', () => {
    const room = new Room('TESTY', 2)
    const id = room.join('a', { send: () => {} } as never) as number
    room.setTeam(id, 'T')
    room.setTeamMax(1)
    room.tick() // the quota trickles in one bot per tick (row 1.174a); the CT bot lands next tick
    room.tick() // gate opens, freeze begins
    room.game.freezeUntilTick = 0
    room.tick()
    const p = room.game.players.get(id)
    if (!p) throw new Error('no player')
    // Replay from the server's exact movement state at this tick. A respawn now falls from the spawn origin
    // (player.cpp:6231, #556), so the player is airborne here: a fresh newPlayerMove (zero velocity, grounded
    // defaults) is a different starting state, not a netcode desync.
    const m = structuredClone(p.move)
    const map = loadArena()
    let seq = 0
    for (let burst = 0; burst < 30; burst++) {
      const n = 1 + (burst % 4)
      const cmds = Array.from({ length: n }, () => cmd(++seq, { forward: 1, yaw: 10 }))
      room.pushInput(id, cmds)
      for (const c of cmds)
        stepPlayer(
          map.bsp,
          m,
          {
            forward: c.forward,
            side: c.side,
            jump: false,
            duck: false,
            walk: false,
            yaw: c.yaw,
            pitch: 0,
          },
          250,
        )
      for (let t = 0; t < 5; t++) room.tick() // gaps with no new commands
    }
    for (let t = 0; t < 20; t++) room.tick()
    expect(p.move.pos[0]).toBeCloseTo(m.pos[0], 3)
    expect(p.move.pos[1]).toBeCloseTo(m.pos[1], 3)
  })
})

describe('room fire press edges (issue #37)', () => {
  it('press counts survive a stall catch-up and are not repeated on a hold tick', () => {
    const room = new Room('TESTZ', 3)
    const id = room.join('a', { send: () => {} } as never) as number
    room.setTeam(id, 'T')
    room.setTeamMax(1)
    room.tick() // the quota trickles in one bot per tick (row 1.174a); the CT bot lands next tick
    room.tick()
    room.game.freezeUntilTick = 0
    room.tick()
    const p = room.game.players.get(id)
    if (!p) throw new Error('no player')
    const cmds = Array.from({ length: 60 }, (_, i) =>
      cmd(i + 1, { fire: true, firePresses: i === 5 || i === 7 || i === 59 ? 1 : 0 }),
    )
    room.pushInput(id, cmds)
    room.tick() // first cmd, then the stall catch-up drops the middle ones and merges their presses
    expect(p.input.firePresses ?? 0).toBe(0)
    room.tick()
    expect(p.input.firePresses).toBe(2)
    for (let t = 0; t < 80; t++) room.tick() // queue drains, then hold ticks repeat the last cmd
    expect(p.input.hold).toBe(true)
    expect(p.input.firePresses ?? 0).toBe(0)
  })
})
