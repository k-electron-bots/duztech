import { describe, expect, it } from 'vitest'
import type { Cmd, ServerMsg } from '@duztech/protocol'
import { newGun, type Player } from '@duztech/sim'
import { Room } from '../src/room'

// Catch-up drop (queue > 40 after the shift, room.ts): a CLICK wholly inside the dropped span
// must still fire once. The coalesce sums firePresses; it must ALSO raise a one-kept-cmd fire
// pulse, sourced only from a dropped cmd carrying BOTH fire=true and a positive edge (the wire
// pairing a real client sends). Without it the sim sees fire=false + firePresses>0 and tryFire
// returns before any gate (gun.ts); the client had already predicted the shot, so the player
// sees fire with no server effect (live symptom 2026-12-11; this proves a bug that can match
// the symptom, not the incident cause).
//
// The edge gate matters: a hold whose press was already drained (shots fired) carries zero new
// edges, so no pulse - a released spray cannot resurrect. A naive OR of every dropped fire flag
// would fire that released auto stream again (the anti-resurrection pin below reds on naive OR).
// Cooldown, death/freeze, dry and reload gates still decide: a pulsed click into a closed gate
// drops, it is not remembered. Coalescing does not reconstruct original order or aim.

const cmd = (seq: number, over: Partial<Cmd> = {}): Cmd => ({
  seq,
  forward: 0,
  side: 0,
  jump: false,
  duck: false,
  walk: false,
  yaw: 0,
  pitch: 0,
  seed: 0,
  fire: false,
  firePresses: 0,
  reload: false,
  scope: false,
  drop: false,
  suicide: false,
  flashlight: false,
  slot: 0,
  lastinv: false,
  viewTick: 0,
  ...over,
})

function gunOf(p: Player, slot: 1 | 2 | 3) {
  const g = p.guns[slot]
  if (!g) throw new Error(`no gun in slot ${slot}`)
  return g
}

const FLOOR = -64
// The proven clear-LOS diagonal from the glock-burst harness: (-2200,-300) toward (-2501.5,-748).
const AIM_YAW = (Math.atan2(-0.829608, -0.558315) * 180) / Math.PI

function live() {
  const room = new Room('CLKD', 5)
  const msgs: ServerMsg[] = []
  const a = room.join('A', { send: (m) => msgs.push(m) }) as number
  room.join('B', { send: () => {} })
  const b = 2
  room.setTeamMax(1)
  room.setTeam(a, 'T')
  room.setTeam(b, 'CT')
  for (let i = 0; i < 1500 && room.game.phase !== 'live'; i++) room.tick()
  const shooter = room.game.players.get(a)
  const target = room.game.players.get(b)
  if (!shooter?.alive || !target?.alive) throw new Error('not live')
  shooter.move.pos = [-2200, -300, FLOOR]
  target.move.pos = [-2200 - 0.558315 * 512, -300 - 0.829608 * 512, FLOOR]
  return { room, msgs, a, shooter, target }
}

const shotCount = (msgs: ServerMsg[], id: number) =>
  msgs
    .filter((m) => m.t === 'snap')
    .flatMap((m) => (m as { events?: { t: string; id?: number }[] }).events ?? [])
    .filter((e) => e.t === 'shot' && e.id === id).length

/** 45 queued cmds so the first drain shifts one, then drops the middle into the first kept cmd. */
function backlog(fromSeq: number, span: (s: number) => Partial<Cmd>): Cmd[] {
  const out: Cmd[] = []
  for (let s = fromSeq; s < fromSeq + 45; s++) out.push(cmd(s, span(s)))
  return out
}

describe('catch-up drop preserves one-shot fire intent', () => {
  it('control: a click with no backlog fires and damages', () => {
    const { room, msgs, a, shooter, target } = live()
    const hp = target.health
    const ammo = gunOf(shooter, 2 as 1 | 2 | 3).ammo
    room.pushInput(a, [cmd(1, { fire: true, firePresses: 1, yaw: AIM_YAW })])
    room.tick()
    room.pushInput(a, [cmd(2, { yaw: AIM_YAW })])
    for (let i = 0; i < 5; i++) room.tick()
    expect(gunOf(shooter, 2 as 1 | 2 | 3).ammo).toBe(ammo - 1)
    expect(target.health).toBeLessThan(hp)
    expect(shotCount(msgs, a)).toBe(1)
  })

  it('a click inside the dropped span still fires once (press and release both dropped)', () => {
    const { room, msgs, a, shooter, target } = live()
    shooter.guns[1] = newGun('awp')
    shooter.slot = 1
    for (let i = 0; i < 160; i++) room.tick() // deploy
    room.pushInput(a, [cmd(1, { scope: true, yaw: AIM_YAW })])
    room.tick()
    for (let i = 0; i < 35; i++) room.tick() // zoom cooldown
    const hp = target.health
    const ammo = gunOf(shooter, 1 as 1 | 2 | 3).ammo
    room.pushInput(
      a,
      backlog(2, (s) =>
        s === 6 ? { fire: true, firePresses: 1, yaw: AIM_YAW } : { yaw: AIM_YAW },
      ),
    )
    room.tick()
    for (let i = 0; i < 5; i++) room.tick()
    expect(gunOf(shooter, 1 as 1 | 2 | 3).ammo).toBe(ammo - 1)
    expect(target.health).toBeLessThan(hp)
    expect(shotCount(msgs, a)).toBe(1)
  })

  it('two clicks inside the dropped span fire once, not a burst (presses are not remembered)', () => {
    const { room, msgs, a, shooter } = live()
    shooter.guns[1] = newGun('awp')
    shooter.slot = 1
    for (let i = 0; i < 160; i++) room.tick()
    room.pushInput(a, [cmd(1, { scope: true, yaw: AIM_YAW })])
    room.tick()
    for (let i = 0; i < 35; i++) room.tick()
    const ammo = gunOf(shooter, 1 as 1 | 2 | 3).ammo
    room.pushInput(
      a,
      backlog(2, (s) =>
        s === 6 || s === 9 ? { fire: true, firePresses: 1, yaw: AIM_YAW } : { yaw: AIM_YAW },
      ),
    )
    room.tick()
    for (let i = 0; i < 20; i++) room.tick()
    expect(gunOf(shooter, 1 as 1 | 2 | 3).ammo).toBe(ammo - 1)
    expect(shotCount(msgs, a)).toBe(1)
  })

  it('held auto fire dropped mid-spray keeps firing on the held kept cmds', () => {
    const { room, msgs, a, shooter, target } = live()
    shooter.guns[1] = newGun('m4a1')
    shooter.slot = 1
    for (let i = 0; i < 160; i++) room.tick()
    const hp = target.health
    const ammo = gunOf(shooter, 1 as 1 | 2 | 3).ammo
    room.pushInput(
      a,
      backlog(1, (s) =>
        s >= 5 ? { fire: true, firePresses: s === 5 ? 1 : 0, yaw: AIM_YAW } : { yaw: AIM_YAW },
      ),
    )
    for (let i = 0; i < 25; i++) room.tick()
    expect(gunOf(shooter, 1 as 1 | 2 | 3).ammo).toBeLessThan(ammo - 1) // several rounds, not just one
    expect(target.health).toBeLessThan(hp)
    expect(shotCount(msgs, a)).toBeGreaterThan(1)
  })

  it('a press drained before the span, held through it, released at the kept cmd: no resurrection', () => {
    const { room, msgs, a, shooter } = live()
    shooter.guns[1] = newGun('m4a1')
    shooter.slot = 1
    for (let i = 0; i < 160; i++) room.tick()
    room.pushInput(a, [cmd(1, { fire: true, firePresses: 1, yaw: AIM_YAW })])
    room.tick() // the press fires; the m4a1 cycle (9 ticks) is closed
    const ammoAfterPress = gunOf(shooter, 1 as 1 | 2 | 3).ammo
    // Hold the trigger through 7 drained ticks (gate closed: no further shots, prevFire stays true).
    for (let s = 2; s <= 8; s++) {
      room.pushInput(a, [cmd(s, { fire: true, yaw: AIM_YAW })])
      room.tick()
    }
    // Held-with-zero-edges fills the dropped span; the release lands on the first kept cmd,
    // which drains the tick the cycle reopens. A naive OR of the dropped fire bits would fire
    // this auto stream again on release; the edge-gated pulse must not (no new press).
    room.pushInput(
      a,
      backlog(9, (s) => (s <= 33 ? { fire: true, yaw: AIM_YAW } : { yaw: AIM_YAW })),
    )
    const shotsBefore = shotCount(msgs, a)
    for (let i = 0; i < 8; i++) room.tick()
    expect(gunOf(shooter, 1 as 1 | 2 | 3).ammo).toBe(ammoAfterPress)
    expect(shotCount(msgs, a)).toBe(shotsBefore)
  })

  it('a pulsed click into a closed cooldown drops and is never retried', () => {
    const { room, msgs, a, shooter } = live()
    const ammo0 = gunOf(shooter, 2 as 1 | 2 | 3).ammo
    room.pushInput(a, [cmd(1, { fire: true, firePresses: 1, yaw: AIM_YAW })])
    room.tick()
    expect(gunOf(shooter, 2 as 1 | 2 | 3).ammo).toBe(ammo0 - 1) // the press fired; its cycle is now closed
    room.pushInput(
      a,
      backlog(2, (s) =>
        s === 6 ? { fire: true, firePresses: 1, yaw: AIM_YAW } : { yaw: AIM_YAW },
      ),
    )
    room.tick()
    for (let i = 0; i < 40; i++) room.tick() // well past the 16-tick glock cycle
    expect(gunOf(shooter, 2 as 1 | 2 | 3).ammo).toBe(ammo0 - 1)
    expect(shotCount(msgs, a)).toBe(1)
  })

  it('threshold: a 41-deep queue does NOT drop, the click drains in order', () => {
    const { room, msgs, a, shooter } = live()
    const ammo = gunOf(shooter, 2 as 1 | 2 | 3).ammo
    room.pushInput(
      a,
      Array.from({ length: 41 }, (_, i) =>
        cmd(i + 1, i === 4 ? { fire: true, firePresses: 1, yaw: AIM_YAW } : { yaw: AIM_YAW }),
      ),
    )
    for (let i = 0; i < 8; i++) room.tick()
    expect(gunOf(shooter, 2 as 1 | 2 | 3).ammo).toBe(ammo - 1)
    expect(shotCount(msgs, a)).toBe(1)
  })
})
