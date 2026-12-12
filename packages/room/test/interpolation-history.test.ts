import { expect, it } from 'vitest'
import type { Cmd, NetEvent, ServerMsg } from '@duztech/protocol'
import { newGun } from '@duztech/sim'
import { sampleAt, TickClock, viewTickAt } from '../../../apps/client/src/interp'
import { Room } from '../src/room'

function required<T>(value: T | null | undefined, label: string): T {
  if (value == null) throw new Error(`Missing ${label}`)
  return value
}

type Snap = Extract<ServerMsg, { t: 'snap' }>
const cmd = (seq: number, bump: Partial<Cmd> = {}): Cmd => ({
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
  ...bump,
})
// Room's ordinary serialized snapshots feed the production client interpolation/command tick,
// then an ordinary one-command shot returns through the real room to Game.
for (const [phase, edge, direct] of [
  [-1, false],
  [0, false],
  [1, false],
  [4, false],
  [0, true],
  [0, true, true],
] as const)
  it(`rewinds to the published moving target at frame ${phase}ms${direct ? ' (direct sim input keeps pre-step edge hit)' : edge ? ' (edge miss)' : ''}`, () => {
    let clock = 1000,
      seq = 0
    const sent: { at: number; msg: ServerMsg }[] = []
    const room = new Room('INTP', 5, () => clock)
    const a = required(
      room.join('A', { send: (m) => sent.push({ at: clock, msg: structuredClone(m) }) }),
      'shooter seat',
    )
    const b = required(room.join('B', { send: () => {} }), 'target seat')
    room.setTeamMax(1)
    room.setTeam(a, 'T')
    room.setTeam(b, 'CT')
    function step(aCmd: Partial<Cmd> = {}, bCmd: Partial<Cmd> = {}) {
      clock += 10
      seq++
      room.pushInput(a, [cmd(seq, aCmd)])
      room.pushInput(b, [cmd(seq, bCmd)])
      room.tick()
    }
    for (let i = 0; i < 1500 && room.game.phase !== 'live'; i++) step()
    const g = room.game,
      s = required(g.players.get(a), 'shooter'),
      t = required(g.players.get(b), 'target')
    expect(g.phase).toBe('live')
    expect([s.bot, t.bot]).toEqual([false, false])
    expect(g.players.size).toBe(2)
    s.move.pos = [-2499.99, -987.99, -63.96875]
    t.move.pos = [-1929.99, -1080, -63.96875]
    t.armor = 0
    s.slot = 1
    s.guns[1] = newGun('awp')
    const targetCmd = { yaw: 90, forward: 1 }
    room.pingSeat(a)
    const msg = sent.at(-1)?.msg
    expect(msg?.t).toBe('sping')
    for (let j = 0; j < 4; j++) step()
    if (msg?.t === 'sping') room.pong(a, msg.n)
    expect(room.rewindCap(a)).toBe(17)
    step({ scope: true }, targetCmd)
    const position = new Map<number, number[]>()
    const move = () => {
      step({}, targetCmd)
      position.set(g.tick, [...t.move.pos])
    }
    const align = g.tick + 40 + ((5 - (g.tick % 5)) % 5)
    while (g.tick < align) move()
    const anchor = required(
      sent.find((x) => x.msg.t === 'snap' && x.msg.tick === align),
      'anchor snapshot',
    )
    const sendAt = anchor.at + 20 + phase // downlink and uplink 20 ms each, same ordinary 40ms RTT as ping
    while (clock + 10 <= sendAt) move()
    const latest = sent.filter((x) => x.msg.t === 'snap' && x.at + 20 <= sendAt).slice(-4)
    const tickClock = new TickClock(),
      snaps: Snap[] = []
    for (const { at, msg } of latest)
      if (msg.t === 'snap') {
        tickClock.onSnap(msg.tick, at + 20)
        snaps.push(msg)
      }
    const desired = tickClock.tickAt(sendAt - 100),
      sentTick = viewTickAt(tickClock, sendAt, 100)
    const selected = required(sampleAt(snaps, b, desired), 'render sample'),
      expected = required(position.get(sentTick), 'post-step position'),
      previous = required(position.get(sentTick - 1), 'previous position')
    expect(sentTick).toBe(align - 10 + (phase < 0 ? -1 : 0))
    expect(expected[1] - previous[1]).toBeGreaterThan(0.5)
    const shotAt = sendAt + 20
    while (clock + 10 < shotAt) move()
    const [x, y, z] = g.eyePos(s),
      [tx, ty, tz] = selected.pos
    // At the exact boundary this ray grazes the trailing silhouette. It lies outside
    // the published position but catches the older pose if history is one step stale.
    const dx = tx - x,
      dy = ty - y + (edge ? -8 : 0),
      dz = tz + 43 - z
    const o = g as unknown as {
      bodies(tick: number, fromSnapshot?: boolean): { id: number; pos: number[] }[]
    }
    const old = o.bodies
    let read: { tick: number; pos: number[] } | undefined
    o.bodies = function (tick, fromSnapshot) {
      const p = old.call(this, tick, fromSnapshot)
      read = {
        tick,
        pos: [
          ...required(
            p.find((x) => x.id === b),
            'rewound target',
          ).pos,
        ],
      }
      return p
    }
    const hp = t.health,
      clip = s.guns[1].ammo,
      shotTick = g.tick + 1
    const fire = {
      yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
      pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
      viewTick: sentTick,
      fire: true,
      firePresses: 1,
    }
    if (direct) {
      // Same human seat, same command values, but no Room-produced snapshot contract.
      // This catches both global reindexing and using the player's bot flag as a proxy.
      const { viewTickFromSnapshot: _roomMarker, ...input } = s.input
      s.input = {
        ...input,
        cmd: { ...input.cmd, yaw: fire.yaw, pitch: fire.pitch },
        fire: true,
        firePresses: 1,
        viewTick: sentTick,
        hold: false,
      }
      const events = g.step()
      o.bodies = old
      expect(events.filter((e) => e.t === 'shot' && e.id === a)).toHaveLength(1)
      expect(events.filter((e) => e.t === 'hit' && e.target === b)).toHaveLength(1)
      expect(hp - t.health).toBe(70)
      expect(read).toEqual({ tick: sentTick, pos: previous })
      return
    }
    step(fire, targetCmd)
    o.bodies = old
    expect(s.guns[1].ammo).toBe(clip - 1)
    expect(read?.tick).toBe(sentTick)
    expect(shotTick - sentTick).toBeLessThan(17)
    for (let j = 0; j < 5; j++) move()
    const recent = sent
      .filter((x) => x.msg.t === 'snap' && x.msg.tick >= shotTick)
      .flatMap((x) => (x.msg as Snap).events)
    expect(recent.filter((e) => e.t === 'shot' && e.id === a)).toHaveLength(1)
    if (phase === 0) expect(selected.pos).toEqual(expected)
    const hits = recent.filter(
      (e): e is Extract<NetEvent, { t: 'hit' }> => e.t === 'hit' && e.id === a && e.target === b,
    )
    expect(hits).toHaveLength(edge ? 0 : 1)
    if (!edge) expect(hits[0]?.dmg).toBe(56)
    expect(hp - t.health).toBe(edge ? 0 : 56)
    expect(read?.pos).toEqual(expected)
  })
