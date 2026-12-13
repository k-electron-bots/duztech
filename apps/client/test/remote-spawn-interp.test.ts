import type { Cmd, ServerMsg } from '@duztech/protocol'
import { expect, it } from 'vitest'
import { Room } from '../../../packages/room/src/room'
import { sampleRemoteAt } from '../src/remote-interp'

type Snap = Extract<ServerMsg, { t: 'snap' }>

function roundRestart(survives: boolean, long = false) {
  const room = new Room('SPAWN', 7, () => 0)
  room.setFillBots(false)
  const snaps: Snap[] = []
  const viewer = room.join('Viewer', {
    send(m) {
      if (m.t === 'snap') snaps.push(structuredClone(m))
    },
  }) as number
  const remote = room.join('Remote', { send() {} }) as number
  expect(room.setTeam(viewer, 'CT')).toBe(true)
  expect(room.setTeam(remote, 'T')).toBe(true)
  let seq = 0
  const command = (id: number, fields: Partial<Cmd> = {}) => {
    room.pushInput(id, [
      {
        seq: ++seq,
        forward: 0,
        side: 0,
        yaw: 0,
        pitch: 0,
        jump: false,
        duck: false,
        walk: false,
        fire: false,
        reload: false,
        scope: false,
        slot: 0,
        viewTick: 0,
        ...fields,
      },
    ])
    room.tick()
  }
  for (let i = 0; i < 660; i++) room.tick()
  const start = snaps.at(-1)?.players.find((p) => p.id === remote)
  expect(start?.alive).toBe(true)
  if (long) {
    for (let i = 0; i < 85; i++) command(remote, { forward: 1, yaw: 0 })
    for (let i = 0; i < 140; i++) command(remote, { forward: 1, yaw: 90 })
  } else {
    for (let i = 0; i < 28; i++) command(remote, { forward: 1, yaw: 0 })
  }
  command(survives ? viewer : remote, { suicide: true })
  for (let i = 0; i < 540; i++) command(remote)
  const at = snaps
    .map((s) => s.events.some((e) => e.t === 'spawn' && e.id === remote))
    .lastIndexOf(true)
  const before = snaps[at - 1] as Snap,
    spawn = snaps[at] as Snap
  const old = before.players.find((p) => p.id === remote)
  const fresh = spawn.players.find((p) => p.id === remote)
  if (!old || !fresh) throw new Error('Missing remote player around round restart')
  expect(before.roundWinner).not.toBeNull()
  expect(spawn.roundWinner).toBeNull()
  expect(old.alive).toBe(survives)
  expect(fresh.alive).toBe(true)
  const distance = Math.hypot(fresh.pos[0] - old.pos[0], fresh.pos[1] - old.pos[1])
  const history = snaps.slice(at - 4, at + 1)
  return { remote, history, spawn, old, fresh, distance, following: snaps.slice(at + 1) }
}

it.each([false, true])(
  'does not draw an old remote pose after a normal restart (survived: %s)',
  (survives) => {
    const { remote, history, spawn, fresh, distance } = roundRestart(survives)
    expect(distance).toBeGreaterThan(10)
    expect(distance).toBeLessThan(300)
    expect(sampleRemoteAt(history, remote, spawn.tick - 10)?.pos).toEqual(fresh.pos)
    expect(sampleRemoteAt(history, remote, spawn.tick - 2.5)?.pos).toEqual(fresh.pos)
  },
)

it('rejects a stale pose even when a long restart would trigger the distance fallback later', () => {
  const { remote, history, spawn, fresh, distance } = roundRestart(true, true)
  expect(distance).toBeGreaterThan(300)
  expect(sampleRemoteAt(history, remote, spawn.tick - 10)?.pos).toEqual(fresh.pos)
})

it('uses two new-life snapshots for ordinary interpolation and does not extrapolate from the previous life', () => {
  const { remote, history, spawn, fresh, following } = roundRestart(true)
  expect(sampleRemoteAt(history, remote, spawn.tick + 3)?.pos).toEqual(fresh.pos)
  const next = following[0]
  const settled = next?.players.find((p) => p.id === remote)
  if (!next || !settled) throw new Error('Missing the second new-life snapshot')
  expect(settled.pos[2]).not.toBe(fresh.pos[2])
  const z = sampleRemoteAt([...history, next], remote, (spawn.tick + next.tick) / 2)?.pos[2]
  expect(z).toBeCloseTo((fresh.pos[2] + settled.pos[2]) / 2, 8)
})
