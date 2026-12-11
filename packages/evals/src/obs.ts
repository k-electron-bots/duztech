/**
 * Observation contract for learned-policy evals (spec 011). One pure function, shared by every game adapter,
 * so the same policy sees the same kind of information on both games. Nothing here knows a game's wire format:
 * adapters convert their own state into a WorldView, and this file decides what a player may legitimately know.
 *
 * Rules (frozen with OBS_VERSION):
 *  - Own state is always visible.
 *  - An enemy is visible only inside the view frustum (OBS_HALF_FOV_H / OBS_HALF_FOV_V around the view direction)
 *    with a clear line from the eye to at least one of three body points, from the game's native visibility source. Dead players are never listed.
 *  - A teammate is listed when it passes the same sight test, or when it is in the radar list the adapter supplies.
 *  - Sounds come only from enemies, only inside the audible range table below, at the true source position.
 *  - Hidden players leave no trace: no id, no position, no count.
 *  - Terrain (v2): exactly three scalars from the game's own water and floor traces, see TERRAIN below.
 */
import { EYE_DUCK, EYE_STAND, type RayWorld } from '@duztech/sim'

export const OBS_VERSION = 4

/** View frustum half angles in degrees: about 100 horizontal (judge ruling), 4:3 view for the vertical. */
export const OBS_HALF_FOV_H = 50
export const OBS_HALF_FOV_V =
  (Math.atan(Math.tan((OBS_HALF_FOV_H * Math.PI) / 180) * 0.75) * 180) / Math.PI

/**
 * Body sample heights above the feet: head, chest (the player origin), feet. [R] the reference bot vision
 * (botaimspot.ts enemyParts, cs_bot_vision.cpp IsVisible): chest at the origin (feet + 36 standing, + 18 ducked),
 * head 25 above it, feet 34 below it standing and 14 below it ducked. Eye heights come from the sim constants.
 */
export const BODY_POINTS_STAND = [61, 36, 2]
export const BODY_POINTS_DUCK = [43, 18, 4]

/** Sound range table (judge ruling, same on both games). Unsilenced shots are heard map-wide on the arena. */
export const HEAR_STEP = 1250 // [R] room.ts STEP_HEAR_RANGE
export const HEAR_SILENCED = 500 // [U], a rig capture can tighten it
export const HEAR_QUIET = 1100 // [R] reload start, dry click, zoom toggle, landing with fall damage >= 1 (row 1.193)
export const HEAR_MAP_WIDE = Number.POSITIVE_INFINITY

/**
 * TERRAIN (v3, judge ruling): six scalars, fixed probes, no configuration.
 *  - selfWater: water level at the agent's own feet position, 0..3 (dry, feet, waist, eyes) divided by 3.
 *  - aheadWater: the same level at a probe TERRAIN_PROBE units horizontally ahead of the feet along the VIEW YAW
 *    (pitch ignored), same height and same ducked state as the agent. Forward only.
 *  - dropF, dropR, dropB, dropL: (floor height under self - floor height at the probe) / 100, clamped to [-1, 1];
 *    positive means the floor falls away. The probe is TERRAIN_PROBE units from the feet at view yaw +0 (F),
 *    -90 (R), +180 (B) and +90 (L). Pitch is ignored. Replaces v2's forward-only aheadDrop (which was blind to a
 *    rim at the sides and back, where the dominant self-death happened).
 * Floor height at (x, y) is the z of the first surface met by a ray straight down from TERRAIN_STEP above the
 * agent's feet, up to TERRAIN_REACH down. No surface found: the agent's own floor falls back to its feet z, and the
 * probe floor falls back to own floor - TERRAIN_REACH (a void saturates the drop at 1). A probe start inside solid
 * geometry reads as floor = the start height (a wall ahead looks like a small rise, never a drop).
 * Each game supplies a native Terrain; the arithmetic here is shared.
 */
export const TERRAIN_PROBE = 40
export const TERRAIN_STEP = 18
export const TERRAIN_REACH = 1000
export const TERRAIN_DROP_SCALE = 100

export interface Terrain {
  /** Water level 0..3 for a player standing with feet at `feet`, from the game's native water check. */
  waterLevel(feet: V3, ducked: boolean): number
  /** Floor z under (x, y), searched down from `fromZ` for at most `reach` units; null when nothing is hit.
   *  A start inside solid geometry returns `fromZ`. */
  floorZ(x: number, y: number, fromZ: number, reach: number): number | null
}

export interface TerrainObs {
  selfWater: number
  aheadWater: number
  dropF: number
  dropR: number
  dropB: number
  dropL: number
}

export type V3 = [number, number, number]

export interface ViewPlayer {
  id: number
  team: 'T' | 'CT'
  alive: boolean
  pos: V3 // feet origin
  vel: V3
  yaw: number // degrees
  pitch: number // degrees, positive = looking up (adapters convert)
  ducked: boolean
  health: number
  armor: number
  /** Held weapon id; fixed vocabulary shared by both games. */
  weapon: string
  ammo: number
  reserve: number
  reloading: boolean
  onGround: boolean
}

export type SoundKind = 'shot' | 'step' | 'reload' | 'dry' | 'zoom' | 'land'
export interface ViewSound {
  kind: SoundKind
  sourceId: number
  weapon?: string
  silenced?: boolean
}

export interface RoundInfo {
  frozen: boolean
  /** Ticks since the round went live (0 during freeze). */
  liveTicks: number
}

export interface WorldView {
  selfId: number
  players: ViewPlayer[]
  /** Events of the last observation interval. */
  sounds: ViewSound[]
  /** Teammate ids the game's radar currently reveals to self (positions are read from `players`, rounded by the adapter). */
  radar: number[]
  round: RoundInfo
  /** The game's native water and floor traces. */
  terrain: Terrain
}

export interface SeenEnemy {
  /** Eye-frame offset of the chest point: forward, right, up (units). */
  fwd: number
  right: number
  up: number
  dist2d: number
  /** Which of head / chest / feet had a clear ray. */
  parts: [boolean, boolean, boolean]
  vel: V3
  /** Enemy view yaw relative to self view yaw, degrees in (-180, 180]. */
  relYaw: number
  weapon: string
  ducked: boolean
}

export interface SeenMate {
  fwd: number
  right: number
  up: number
  seen: boolean
  health: number
}

export interface HeardSound {
  kind: SoundKind
  fwd: number
  right: number
  up: number
  dist: number
}

export interface Observation {
  v: typeof OBS_VERSION
  self: {
    pos: V3
    vel: V3
    yaw: number
    pitch: number
    health: number
    armor: number
    weapon: string
    ammo: number
    reserve: number
    reloading: boolean
    onGround: boolean
    ducked: boolean
    alive: boolean
  }
  enemies: SeenEnemy[]
  mates: SeenMate[]
  sounds: HeardSound[]
  terrain: TerrainObs
  frozen: boolean
  liveTicks: number
}

const rad = (d: number) => (d * Math.PI) / 180
const wrap = (d: number) => {
  let x = ((((d + 180) % 360) + 360) % 360) - 180
  if (x === -180) x = 180
  return x
}

const bodyPoints = (p: ViewPlayer): [number, number, number] =>
  (p.ducked ? BODY_POINTS_DUCK : BODY_POINTS_STAND) as [number, number, number]

const eyeOf = (p: ViewPlayer): V3 => [
  p.pos[0],
  p.pos[1],
  p.pos[2] + (p.ducked ? EYE_DUCK : EYE_STAND),
]

/** Eye-frame basis from yaw and pitch (pitch positive = up). */
function basis(yaw: number, pitch: number) {
  const y = rad(yaw)
  const p = rad(pitch)
  const f: V3 = [Math.cos(y) * Math.cos(p), Math.sin(y) * Math.cos(p), Math.sin(p)]
  const r: V3 = [Math.sin(y), -Math.cos(y), 0]
  const u: V3 = [-Math.cos(y) * Math.sin(p), -Math.sin(y) * Math.sin(p), Math.cos(p)]
  return { f, r, u }
}
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

function toEyeFrame(eye: V3, yaw: number, pitch: number, at: V3) {
  const b = basis(yaw, pitch)
  const d: V3 = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]]
  return { fwd: dot(d, b.f), right: dot(d, b.r), up: dot(d, b.u), d }
}

function inFrustum(fwd: number, right: number, up: number): boolean {
  if (fwd <= 0) return false
  return (
    Math.abs(Math.atan2(right, fwd)) <= rad(OBS_HALF_FOV_H) &&
    Math.abs(Math.atan2(up, fwd)) <= rad(OBS_HALF_FOV_V)
  )
}

/**
 * Where line of sight comes from. Each game supplies its own native source (sim map geometry on the replica, the
 * stock engine's own visibility on the reference side); the semantics around it live here. `point` indexes
 * head 0, chest 1, feet 2 of the target. Only called for points already inside the view frustum.
 */
export type Visibility = (viewerId: number, targetId: number, point: 0 | 1 | 2) => boolean

/** Replica-side source: a ray against the sim map geometry from the viewer's eye to the target point. */
export function rayVisibility(world: RayWorld, players: readonly ViewPlayer[]): Visibility {
  const byId = new Map(players.map((p) => [p.id, p]))
  return (viewerId, targetId, point) => {
    const v = byId.get(viewerId)
    const t = byId.get(targetId)
    if (!v || !t) return false
    const hs = t.ducked ? BODY_POINTS_DUCK : BODY_POINTS_STAND
    return clearRay(world, eyeOf(v), [t.pos[0], t.pos[1], t.pos[2] + (hs[point] ?? 0)])
  }
}

function clearRay(world: RayWorld, eye: V3, to: V3): boolean {
  const dx = to[0] - eye[0]
  const dy = to[1] - eye[1]
  const dz = to[2] - eye[2]
  const d = Math.hypot(dx, dy, dz)
  if (d < 1e-6) return true
  return world.raycast(eye, [dx / d, dy / d, dz / d], d) >= d - 1
}

/** Range of a sound to an enemy listener. Events are placed at the true source position: no hearing-error model. */
export function audibleRange(s: ViewSound): number {
  if (s.kind === 'step') return HEAR_STEP
  if (s.kind === 'shot') return s.silenced ? HEAR_SILENCED : HEAR_MAP_WIDE
  return HEAR_QUIET
}

/** Sight test for one target from one viewer. Returns the per-point clear flags, or null when no point is seen. */
export function sight(
  see: Visibility,
  viewer: ViewPlayer,
  target: ViewPlayer,
): [boolean, boolean, boolean] | null {
  const eye = eyeOf(viewer)
  const hs = target.ducked ? BODY_POINTS_DUCK : BODY_POINTS_STAND
  const flags: [boolean, boolean, boolean] = [false, false, false]
  let any = false
  for (let i = 0; i < 3; i++) {
    const pt: V3 = [target.pos[0], target.pos[1], target.pos[2] + (hs[i] as number)]
    const f = toEyeFrame(eye, viewer.yaw, viewer.pitch, pt)
    if (!inFrustum(f.fwd, f.right, f.up)) continue
    if (see(viewer.id, target.id, i as 0 | 1 | 2)) {
      flags[i] = true
      any = true
    }
  }
  return any ? flags : null
}

/** The six terrain scalars for one player, from a native Terrain. */
export function terrainObs(t: Terrain, me: ViewPlayer): TerrainObs {
  const at = (off: number): V3 => {
    const y = rad(me.yaw + off)
    return [
      me.pos[0] + TERRAIN_PROBE * Math.cos(y),
      me.pos[1] + TERRAIN_PROBE * Math.sin(y),
      me.pos[2],
    ]
  }
  const from = me.pos[2] + TERRAIN_STEP
  const own = t.floorZ(me.pos[0], me.pos[1], from, TERRAIN_REACH) ?? me.pos[2]
  const drop = (p: V3): number => {
    const floor = t.floorZ(p[0], p[1], from, TERRAIN_REACH) ?? own - TERRAIN_REACH
    return Math.max(-1, Math.min(1, (own - floor) / TERRAIN_DROP_SCALE))
  }
  const ahead = at(0)
  return {
    selfWater: t.waterLevel(me.pos, me.ducked) / 3,
    aheadWater: t.waterLevel(ahead, me.ducked) / 3,
    dropF: drop(ahead),
    dropR: drop(at(-90)),
    dropB: drop(at(180)),
    dropL: drop(at(90)),
  }
}

/** Build one agent's observation. */
export function observe(see: Visibility, view: WorldView): Observation {
  const me = view.players.find((p) => p.id === view.selfId)
  if (!me) throw new Error(`observe: self ${view.selfId} not in view`)
  const eye = eyeOf(me)
  const enemies: SeenEnemy[] = []
  const mates: SeenMate[] = []
  const radar = new Set(view.radar)

  if (me.alive) {
    for (const o of view.players) {
      if (o.id === me.id || !o.alive) continue
      const flags = sight(see, me, o)
      if (o.team !== me.team) {
        if (!flags) continue
        const chest: V3 = [o.pos[0], o.pos[1], o.pos[2] + bodyPoints(o)[1]]
        const f = toEyeFrame(eye, me.yaw, me.pitch, chest)
        enemies.push({
          fwd: f.fwd,
          right: f.right,
          up: f.up,
          dist2d: Math.hypot(o.pos[0] - me.pos[0], o.pos[1] - me.pos[1]),
          parts: flags,
          vel: o.vel,
          relYaw: wrap(o.yaw - me.yaw),
          weapon: o.weapon,
          ducked: o.ducked,
        })
      } else if (flags || radar.has(o.id)) {
        const chest: V3 = [o.pos[0], o.pos[1], o.pos[2] + bodyPoints(o)[1]]
        const f = toEyeFrame(eye, me.yaw, me.pitch, chest)
        mates.push({ fwd: f.fwd, right: f.right, up: f.up, seen: flags !== null, health: o.health })
      }
    }
  }

  const sounds: HeardSound[] = []
  if (me.alive) {
    for (const s of view.sounds) {
      const src = view.players.find((p) => p.id === s.sourceId)
      if (!src || src.team === me.team) continue
      if (!src.alive && s.kind !== 'land') continue
      const d = Math.hypot(src.pos[0] - me.pos[0], src.pos[1] - me.pos[1], src.pos[2] - me.pos[2])
      if (d > audibleRange(s)) continue // inclusive, like the room's step range (<=)
      const at: V3 = src.pos
      const f = toEyeFrame(eye, me.yaw, me.pitch, at)
      sounds.push({ kind: s.kind, fwd: f.fwd, right: f.right, up: f.up, dist: d })
    }
  }

  return {
    v: OBS_VERSION,
    self: {
      pos: me.pos,
      vel: me.vel,
      yaw: me.yaw,
      pitch: me.pitch,
      health: me.health,
      armor: me.armor,
      weapon: me.weapon,
      ammo: me.ammo,
      reserve: me.reserve,
      reloading: me.reloading,
      onGround: me.onGround,
      ducked: me.ducked,
      alive: me.alive,
    },
    enemies,
    mates,
    sounds,
    terrain: terrainObs(view.terrain, me),
    frozen: view.round.frozen,
    liveTicks: view.round.liveTicks,
  }
}
