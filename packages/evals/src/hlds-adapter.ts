/** Rig-only wire adapter. It imports the exact production-side policy and observation code. */
import type { Action, Policy } from './client'
import { DECISION_EVERY_TICKS, emptyAction } from './client'
import {
  OBS_VERSION,
  type Observation,
  observe,
  TERRAIN_PROBE,
  TERRAIN_REACH,
  TERRAIN_STEP,
  type Terrain,
  terrainObs,
  type V3,
  type ViewPlayer,
  type ViewSound,
} from './obs'

const weapons = [
  '',
  'p228',
  'glock18',
  'scout',
  'hegrenade',
  'xm1014',
  'c4',
  'mac10',
  'aug',
  'smokegrenade',
  'elite',
  'fiveseven',
  'ump45',
  'sg550',
  'galil',
  'famas',
  'usp',
  'glock18',
  'awp',
  'mp5',
  'm249',
  'm3',
  'm4a1',
  'tmp',
  'g3sg1',
  'flashbang',
  'deagle',
  'sg552',
  'ak47',
  'knife',
  'p90',
]

function numeric(raw: string) {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw))
    throw Error('bad native numeric field')
  const x = Number(raw)
  if (!Number.isFinite(x)) throw Error('non-finite native numeric field')
  return x
}
function uint(raw: string, cap: number) {
  const x = numeric(raw)
  if (!Number.isInteger(x) || x < 0 || x > cap) throw Error('native integer field out of range')
  return x
}

const floorKeys = [0, 1, 2, 3, 4] as const
function nativeTerrain(fields: string[], me: ViewPlayer): Terrain {
  const rad = (me.yaw * Math.PI) / 180
  const probe: V3[] = [
    me.pos,
    ...floorKeys.slice(0, 4).map((i): V3 => {
      const a = rad - (i * Math.PI) / 2
      return [
        me.pos[0] + TERRAIN_PROBE * Math.cos(a),
        me.pos[1] + TERRAIN_PROBE * Math.sin(a),
        me.pos[2],
      ]
    }),
  ]
  const find = (x: number, y: number) =>
    probe.findIndex((q) => Math.abs(q[0] - x) < 1e-4 && Math.abs(q[1] - y) < 1e-4)
  const water = [uint(fields[0], 3), uint(fields[1], 3)]
  const floors = floorKeys.map((i) => (fields[i + 2] === '-' ? null : numeric(fields[i + 2])))
  return {
    waterLevel(feet, ducked) {
      const i = find(feet[0], feet[1])
      if (i < 0 || i > 1 || feet[2] !== me.pos[2] || ducked !== me.ducked)
        throw Error('water probe contract changed')
      return water[i]
    },
    floorZ(x, y, fromZ, reach) {
      const i = find(x, y)
      if (i < 0 || fromZ !== me.pos[2] + TERRAIN_STEP || reach !== TERRAIN_REACH)
        throw Error('floor probe contract changed')
      return floors[i]
    },
  }
}

export interface NativePlayer extends ViewPlayer {
  terrain: Terrain
}
export interface NativeEvent {
  kind: number
  seat: number
  weapon: number
  arg: number
  tick: number
  group: number
  damageType: number
  amount: number
  health: number
  armor: number
}
export interface NativeSnapshot {
  tick: number
  frozen: boolean
  liveTicks: number
  winner: 0 | 1 | 2 | 3
  players: NativePlayer[]
  view: number[][]
  events: NativeEvent[]
}

export function parsePlayer(line: string, seat: number): NativePlayer {
  const [
    tag,
    id,
    t,
    alive,
    x,
    y,
    z,
    vx,
    vy,
    vz,
    yaw,
    pitch,
    ducked,
    hp,
    armor,
    wid,
    ammo,
    reserve,
    reload,
    ground,
    ...probes
  ] = line.split(' ')
  if (tag !== 'P' || uint(id, 12) !== seat || probes.length !== 7 || !['1', '2'].includes(t))
    throw Error('native player row malformed')
  const p: ViewPlayer = {
    id: seat,
    team: t === '1' ? 'T' : 'CT',
    alive: !!uint(alive, 1),
    pos: [numeric(x), numeric(y), numeric(z)],
    vel: [numeric(vx), numeric(vy), numeric(vz)],
    yaw: numeric(yaw),
    pitch: numeric(pitch),
    ducked: !!uint(ducked, 1),
    health: numeric(hp),
    armor: numeric(armor),
    weapon: weapons[uint(wid, 30)],
    ammo: uint(ammo, 1000),
    reserve: uint(reserve, 1000),
    reloading: !!uint(reload, 1),
    onGround: !!uint(ground, 1),
  }
  return { ...p, terrain: nativeTerrain(probes, p) }
}

export function snapshotHead(line: string) {
  const [tag, t, f, l, w, e, ...tail] = line.split(' ')
  if (tag !== 'S' || tail.length) throw Error('native snapshot header malformed')
  return {
    tick: uint(t, 1e9),
    frozen: !!uint(f, 1),
    liveTicks: uint(l, 1e9),
    winner: uint(w, 3) as NativeSnapshot['winner'],
    events: uint(e, 2048),
  }
}

export function parseView(line: string, seat: number, seats: number): number[] {
  const [tag, id, ...parts] = line.split(' ')
  if (tag !== 'V' || uint(id, 12) !== seat || parts.length !== seats)
    throw Error('native visibility row malformed')
  return parts.map((part) => uint(part, 15))
}

export function parseEvent(line: string, seats: number): NativeEvent {
  const [tag, k, p, w, a, tick, group, type, amount, hp, armor, ...tail] = line.split(' ')
  if (tag !== 'E' || tail.length) throw Error('native event row malformed')
  const kind = uint(k, 9)
  const seat = uint(p, seats)
  if (!kind || !seat) throw Error('native event out of range')
  return {
    kind,
    seat,
    weapon: uint(w, 30),
    arg: uint(a, seats),
    tick: uint(tick, 1e9),
    group: uint(group, 255),
    damageType: numeric(type),
    amount: numeric(amount),
    health: numeric(hp),
    armor: numeric(armor),
  }
}

const soundKinds = ['shot', 'step', 'dry', 'reload', 'zoom', 'land'] as const
export function observeNative(s: NativeSnapshot, seat: number): Observation {
  const sounds: ViewSound[] = s.events.flatMap((e) =>
    e.kind > soundKinds.length
      ? []
      : [
          {
            kind: soundKinds[e.kind - 1],
            sourceId: e.seat,
            weapon: weapons[e.weapon],
            silenced: e.kind === 1 && e.arg === 1,
          },
        ],
  )
  const radar = s.view[seat - 1].flatMap((mask, i) => (mask & 8 ? [i + 1] : []))
  return observe((viewer, target, part) => !!(s.view[viewer - 1][target - 1] & (1 << part)), {
    selfId: seat,
    players: s.players,
    terrain: s.players[seat - 1].terrain,
    sounds,
    radar,
    round: { frozen: s.frozen, liveTicks: s.liveTicks },
  })
}

const NATIVE_WIRE_PROTOCOL = 2
export function parseNativeHeader(line: string, seats: number) {
  if (line !== `H ${NATIVE_WIRE_PROTOCOL} ${OBS_VERSION} ${seats}`)
    throw Error('native wire pin mismatch')
  return { protocol: NATIVE_WIRE_PROTOCOL, obsVersion: OBS_VERSION }
}

export class HldsSeat {
  private step = 0
  private yaw = 0
  private pitch = 0 // positive down as in the replica client's actual command
  constructor(private readonly policy: Policy) {}

  decide(obs: Observation): Action {
    if (!obs.self.alive) return emptyAction()
    if (this.step === 0) {
      this.yaw = obs.self.yaw
      this.pitch = -obs.self.pitch
    }
    const a = this.policy(obs, this.step++)
    this.yaw = (((this.yaw + a.dyaw) % 360) + 360) % 360
    this.pitch = Math.max(-89, Math.min(89, this.pitch - a.dpitch))
    return a
  }

  command(step: number, seat: number, a: Action): string {
    const buttons =
      (a.fire ? 1 : 0) |
      (a.jump ? 2 : 0) |
      (a.duck ? 4 : 0) |
      (a.scope ? 2048 : 0) |
      (a.reload && step === 0 ? 8192 : 0)
    return `C ${step} ${seat} ${a.forward} ${a.side} ${this.pitch} ${this.yaw} ${buttons} ${a.slot} ${a.walk ? 1 : 0}\n`
  }
}

export function commandBatch(tick: number, seats: HldsSeat[], actions: Action[]): string {
  let result = `A ${tick} ${seats.length}\n`
  for (let step = 0; step < DECISION_EVERY_TICKS; step++)
    for (const [i, seat] of seats.entries()) result += seat.command(step, i + 1, actions[i])
  return result
}

export function nativeTerrainResult(p: NativePlayer) {
  return terrainObs(p.terrain, p)
}
