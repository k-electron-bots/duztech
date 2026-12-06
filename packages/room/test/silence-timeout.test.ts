import type { Cmd } from '@duztech/protocol'
import { describe, expect, it } from 'vitest'
import { Room, SILENCE_TIMEOUT_MS } from '../src/room'

// Row E34: client-timeout parity (judge ruling 2026-12-05, ADR 0004). An unresponsive client
// (no cmds arriving) stands still and stays killable - stale-input ghost movement is a defect,
// fixed under this row - and the seat is dropped and freed at 30 s of silence; room rules
// (bot backfill, empty-room idle) take over. Silence = no CMDS arriving; healthy dead/lobby
// clients emit neutral keepalive cmds (apps/client keepaliveCmd), so only a truly silent
// client ever times out. Reconnect/rejoin flows are out of scope.
//
// The clock is fake (Room's injected now): the 30 s boundary is pinned exactly, no 30 s
// real-time test.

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

/** A started 1v1 room with a mutable fake clock. bots=N sets the team max (the fill tops each side up to it). */
const setup = (bots = 0) => {
  let t = 0
  const room = new Room('BCDFG', 7, () => t)
  const a = room.join('a', { send() {} }) as number
  const b = room.join('b', { send() {} }) as number
  if (bots) room.setTeamMax(bots)
  room.setTeam(a, 'T')
  room.setTeam(b, 'CT')
  for (let i = 0; i < 900 && room.game.phase === 'freeze'; i++) room.tick()
  if (room.game.phase === 'freeze') throw new Error('still frozen after 900 ticks')
  // advance() moves the fake clock; keepalive() keeps b's seat alive across long advances
  // (silence drops ANY seat at 30 s, so the bystander must keep talking like a real client).
  let bSeq = 0
  return {
    room,
    a,
    b,
    advance: (ms: number) => (t += ms),
    keepalive: () => room.pushInput(b, [cmd(++bSeq)]),
  }
}

const speedOf = (p: { move: { vel: number[] } }) =>
  Math.hypot(p.move.vel[0], p.move.vel[1], p.move.vel[2])

describe('E34 stand-still: a starved client does not ghost-run its last cmd', () => {
  it('movement stops under friction, buttons read false, view stays frozen, player stays in the game', () => {
    const { room, a } = setup() // no bots: nobody shoots the stationary player mid-assertion
    const p = room.game.players.get(a)
    if (!p) throw new Error('no player')
    // Run forward (looking at yaw 40) for 0.25 s to build speed.
    for (let s = 1; s <= 25; s++) {
      room.pushInput(a, [cmd(s, { forward: 1, yaw: 40 })])
      room.tick()
    }
    expect(speedOf(p)).toBeGreaterThan(100) // actually running before the silence
    const posBefore = [...p.move.pos]
    // 1 s of silence (queue empty). The sim runs no movement step on a hold tick
    // (game.ts:697), so the position is frozen EXACTLY; the velocity is preserved, like the
    // reference's no-usercmd no-PM_Move behavior. What the row fixes is the button state: a
    // held trigger / one-shots no longer repeat into the silence.
    for (let i = 0; i < 100; i++) room.tick()
    expect(p.move.pos).toEqual(posBefore)
    // The starved tick's input: stand still, no buttons, view frozen from the last real cmd.
    expect(p.input.hold).toBe(true)
    expect(p.input.cmd.forward).toBe(0)
    expect(p.input.cmd.side).toBe(0)
    expect(p.input.cmd.jump).toBe(false)
    expect(p.input.fire).toBe(false)
    expect(p.input.firePresses ?? 0).toBe(0)
    expect(p.input.cmd.yaw).toBe(40)
    // Stays in the game, killable: the entity is retained, spawned and alive - only the seat's
    // 30 s timeout (below) removes it.
    expect(room.game.players.has(a)).toBe(true)
    expect(p.alive).toBe(true)
  })
})

describe('E34 timeout: the seat is dropped and freed at 30 s of silence', () => {
  it('seat persists at 29.999 s and is gone at 30.001 s; room rules take over', () => {
    const { room, a, b, advance, keepalive } = setup(1)
    room.pushInput(a, [cmd(1)])
    room.tick()
    expect(room.humans).toBe(2)
    advance(SILENCE_TIMEOUT_MS - 1)
    keepalive()
    room.tick()
    expect(room.humans).toBe(2) // 1 ms under the timeout: still seated
    advance(2) // 1 ms over
    room.tick()
    expect(room.humans).toBe(1) // seat dropped and freed
    expect(room.game.players.has(a)).toBe(false) // departure visible on the scoreboard
    expect(room.hostId).toBe(b) // host migrated (a was the host)
    // Bot backfill took over: T keeps its wanted count with a bot.
    expect(room.game.teamCounts().T).toBe(1)
    expect([...room.game.players.values()].some((p) => p.bot && p.team === 'T')).toBe(true)
  })

  it('each arriving cmd resets the 30 s silence clock', () => {
    const { room, a, advance, keepalive } = setup()
    room.pushInput(a, [cmd(1)])
    room.tick()
    advance(20_000)
    room.pushInput(a, [cmd(2)])
    keepalive()
    room.tick()
    advance(SILENCE_TIMEOUT_MS - 1) // 1 ms under since the second cmd
    keepalive()
    room.tick()
    expect(room.humans).toBe(2)
    advance(2)
    room.tick()
    expect(room.humans).toBe(1)
  })

  it('a lobby seat (no team picked) drops at the same boundary', () => {
    let t = 0
    const room = new Room('BCDFG', 7, () => t)
    room.join('a', { send() {} })
    expect(room.humans).toBe(1)
    t += SILENCE_TIMEOUT_MS - 1
    room.tick()
    expect(room.humans).toBe(1) // 1 ms under: still seated
    t += 2 // 1 ms over
    room.tick()
    expect(room.humans).toBe(0)
    expect(room.hostId).toBe(0)
  })
})
