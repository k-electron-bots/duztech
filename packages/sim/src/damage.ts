import { DUCK_Z_STRETCH, FALL_DAMAGE_SCALE, FALL_SAFE_VELOCITY } from './constants'
import type { BoneBox } from './hitbox-bones'
import { type AimPose, BONE_BOXES_BY_POSE, DEFAULT_POSE } from './hitbox-bones'
import { CROUCH_ONEHANDED_INTRO, CROUCH_ONEHANDED_SETTLED } from './hitbox-bones-crouch'
import { CROUCH_KNIFE_INTRO, CROUCH_KNIFE_SETTLED } from './hitbox-bones-crouch-knife'
import { CROUCH_RIFLE_INTRO, CROUCH_RIFLE_SETTLED } from './hitbox-bones-crouch-rifle'
import { STANDING_ONEHANDED } from './hitbox-bones-standing'
import {
  DEFAULT_MATERIAL,
  MATERIALS,
  type PenSpec,
  type PenWall,
  PLAYER_PASS_MULT,
  penetrationChain,
  penetrationJump,
  type ShotPath,
} from './penetration'
import {
  BULLET_TRACE_LENGTH,
  type HullTrace,
  hullCheck,
  hullPlanes,
  type MissContract,
  type PoseBox,
  poseBoxes,
  traceLiveHull,
} from './pose'
import type { Vec3 } from './vec'
import type { WeaponDef } from './weapons'
import type { Box, RayWorld } from './world'

export type HitGroup = 'head' | 'chest' | 'stomach' | 'arms' | 'legs'
export const HIT_MULT: Record<HitGroup, number> = {
  head: 4,
  chest: 1,
  stomach: 1.25,
  arms: 1,
  legs: 0.75,
} // all VERIFIED (harness hitgroup runs: head 4x, stomach 1.25x, legs 0.75x, arms 1x) [R]

export interface Body {
  id: number
  pos: Vec3 // feet center
  ducked: boolean
  /** Facing, degrees (same convention as the move yaw). The hitboxes are body-oriented; absent = 0 (model faces +x). */
  yaw?: number
  /**
   * Victim ref_aim pose class (the wielded weapon's m_szAnimExtention, per docs/hitbox-bone-armed-frame0.md).
   * Absent = DEFAULT_POSE (onehanded): LABELED ASSUMPTION (judge 12-05, #438) for victims whose weapon a
   * capture did not record - both stock starting sidearms share that class.
   */
  pose?: AimPose
  /**
   * Live aim pose inputs (gait.ts state): when present on a standing onehanded body, bullet traces run
   * the LIVE pose (pose.ts, rotated by gaitYaw) instead of the baked frame-0 table. anglesX = pev->angles.x.
   */
  /** pev->frame of an animated knife/elite aim sequence (aimframe.ts); absent = 0. */
  aimFrame?: number
  /** Rows since the duck flip while ducked (0-4 = the dumped crouch intro frames, 5+ = settled); absent when standing. */
  duckFrame?: number
  /** Victim's flinch sequence (99 gut_flinch, 100 head_flinch) while it runs: the live boxes use that pose whatever the weapon class. */
  painSeq?: 99 | 100
  gait?: { b0: number; b1: number; yaw: number; anglesX: number; seq: number }
  health: number
  armor: number
  helmet: boolean
  alive: boolean
}

/**
 * Per-hitgroup hit geometry (row 1.94/1.32), body-oriented. CALIBRATED 12-05 from the retail player
 * models (docs/hitbox-calibration.md, judge-accepted derivation record; urban.mdl and terror.mdl are
 * byte-identical, model files never committed): the 21-bone hitbox table evaluated at the judge-pinned
 * pose - idle sequence (idle1) FRAME 0, standing - and unioned per hitgroup. Coordinates: origin at
 * the feet centre, x forward, y left (model faces +x at yaw 0), z in model units above the feet (the
 * standing origin sits at feet + 36). Left and right groups collapse to one HitGroup because the
 * source treats them identically. Ducked STILL scales z only (hull fraction): the models do not carry
 * a ducked pose (every crouch_* sequence evaluates to standing head z - the lowering is engine-side),
 * so duck geometry stays uncalibrated pending the rig probe; do not guess an offset. OPEN (recorded
 * in the derivation): the right-arm idle1 envelope evaluates asymmetric (x reaching -34.88) and is
 * PROVISIONAL until a rig graze capture validates it. The engine traces per-bone boxes; the union
 * Engine note: bullet traces run PER-BONE in bone space (traceHitboxes below, from
 * docs/hitbox-bone-frame0.md, #429); the union envelopes below remain only for the melee hull
 * fallback (meleeHullTrace), where the engine also inflates each per-bone box - the union is an
 * approximation inside the envelope boundary, accepted for the hull path by the row 1.166 pins.
 */
const HITBOX_SET: readonly {
  group: HitGroup
  x0: number
  x1: number
  y0: number
  y1: number
  z0: number
  z1: number
}[] = [
  { group: 'legs', x0: 0.38, x1: 3.28, y0: -9.52, y1: 3.28, z0: -0.07, z1: 35.28 }, // left leg
  { group: 'legs', x0: -11.6, x1: 3.77, y0: -8.93, y1: 3.77, z0: 0.05, z1: 35.54 }, // right leg
  { group: 'stomach', x0: -6.99, x1: 4.55, y0: -6.51, y1: 4.55, z0: 29.2, z1: 47.88 }, // INTERIM (judge 12-05): z0 extended to -6.8 rel origin (feet 29.2) from the binary's measured stomach hit in the derivation record; the per-bone trace follow-up supersedes this union envelope
  { group: 'chest', x0: -7.76, x1: 5.92, y0: -8.01, y1: 5.92, z0: 47.0, z1: 57.76 },
  { group: 'arms', x0: 2.2, x1: 3.25, y0: -4.09, y1: 3.25, z0: 51.0, z1: 59.1 }, // left arm (provisional)
  { group: 'arms', x0: -34.88, x1: 3.58, y0: -3.66, y1: 3.58, z0: 50.38, z1: 58.57 }, // right arm (PROVISIONAL)
  { group: 'head', x0: -2.59, x1: 3.63, y0: -6.7, y1: 3.63, z0: 58.65, z1: 68.48 },
]

/** The boxes in the body's own frame: origin at the feet centre, x forward, y left. */
export function hitboxesLocal(ducked: boolean): { group: HitGroup; box: Box }[] {
  const s = ducked ? DUCK_Z_STRETCH : 1
  return HITBOX_SET.map((h) => ({
    group: h.group,
    box: [h.x0, h.y0, h.z0 * s, h.x1, h.y1, h.z1 * s] as Box,
  }))
}

/** World-axis boxes at yaw 0 (callers that only need the envelope, e.g. the melee hull fallback). */
export function hitboxes(b: Pick<Body, 'pos' | 'ducked'>): { group: HitGroup; box: Box }[] {
  const [x, y, z] = b.pos
  return hitboxesLocal(b.ducked).map(({ group, box }) => ({
    group,
    box: [x + box[0], y + box[1], z + box[2], x + box[3], y + box[4], z + box[5]] as Box,
  }))
}

/** A world ray moved into a body's frame (translate to the feet, rotate by -yaw); distances are preserved. */
export function toBodyFrame(b: Pick<Body, 'pos' | 'yaw'>, o: Vec3, d: Vec3): { o: Vec3; d: Vec3 } {
  const r = ((b.yaw ?? 0) * Math.PI) / 180
  const c = Math.cos(r)
  const sn = Math.sin(r)
  const ox = o[0] - b.pos[0]
  const oy = o[1] - b.pos[1]
  return {
    o: [ox * c + oy * sn, -ox * sn + oy * c, o[2] - b.pos[2]],
    d: [d[0] * c + d[1] * sn, -d[0] * sn + d[1] * c, d[2]],
  }
}

/**
 * Bullet-trace hit geometry, per bone like the engine (docs/hitbox-calibration.md "Notes for the sim";
 * transforms from docs/hitbox-bone-armed-frame0.md, #437): the body-frame ray is transformed by the
 * inverse (rigid) bone matrix - R^T(p - t) - and slab-clipped against the bone-space AABB; the nearest
 * entry wins. The pose is the victim's ref_aim class (frame 0, center blend cell = level aim; the aim
 * blend's off-center cells and bone controllers are NOT evaluated - the record's measured dims are the
 * center cell). Supersedes the union envelopes for rays; they stay only for the melee hull fallback.
 * Ducked still scales world z by the hull fraction (the lowering is engine-side, not model animation -
 * uncalibrated, do not guess an offset): equivalent to tracing the unscaled geometry with the ray's z
 * stretched by 1/s, which preserves the ray parameter t. skipBones excludes bones this bullet already
 * passed through (same role as the old per-box `passed` keys).
 */
/** Test seam (default off, measurement only): ducked victims use the standing table with the z-stretch (the pre-#871 approximation). Mutant for cv-awp-s1. */
export const hitboxSwitches = { standingWhenDucked: false }

/** Dumped crouch pose per class (#871 onehanded, #914 rifle/knife, all DUZHBT-sourced). elite is off the arena
 * (judge-frozen scope) and keeps the z-stretch fallback below. */
const CROUCH_TABLES: Partial<
  Record<AimPose, { intro: readonly (readonly BoneBox[])[]; settled: readonly BoneBox[] }>
> = {
  onehanded: { intro: CROUCH_ONEHANDED_INTRO, settled: CROUCH_ONEHANDED_SETTLED },
  rifle: { intro: CROUCH_RIFLE_INTRO, settled: CROUCH_RIFLE_SETTLED },
  knife: { intro: CROUCH_KNIFE_INTRO, settled: CROUCH_KNIFE_SETTLED },
}

/** The ducked box set: the dumped crouch intro frames for the first 5 rows after the flip, then the settled pose. */
function crouchBoxes(
  tables: { intro: readonly (readonly BoneBox[])[]; settled: readonly BoneBox[] },
  duckFrame?: number,
): readonly BoneBox[] {
  return duckFrame !== undefined && duckFrame < tables.intro.length
    ? tables.intro[duckFrame]
    : tables.settled
}

/**
 * sv_clienttrace is FIXED AT 1 (judge 2026-12-07): the stock server resets it to 1 every gamerules Think
 * (multiplayer gamerules source), so the runtime cvar never deviates on the oracle. The expansion rule
 * (VERIFIED): margin_j = (svct/2) * colsum_j |R_bone| + DIST_EPSILON, applied at trace time, never baked.
 * The svct 0 plain-AABB path (hitgroup 0, no hitboxes) is never reachable on the oracle and is not ported.
 */
const SV_CLIENTTRACE = 1

export function traceHitboxes(
  o: Vec3,
  d: Vec3,
  ducked: boolean,
  pose?: AimPose,
  skipBones?: ReadonlySet<number>,
  duckFrame?: number,
  contract?: MissContract,
): { t: number; group: HitGroup; bone: number; contains?: boolean } | null {
  // Ducked victims: the dumped crouch pose of the victim's class (hitbox-bones-crouch*, #871 onehanded, #914
  // rifle/knife) replaces the z-stretch approximation. The reference holds the standing pose through the 400 ms
  // transition and flips at +410 ms with no interpolation; the sim's ducked flag flips the same way, so the box
  // set switches with it.
  const tables = CROUCH_TABLES[pose ?? DEFAULT_POSE]
  const crouch = ducked && tables !== undefined && !hitboxSwitches.standingWhenDucked
  const s = ducked && !crouch ? DUCK_Z_STRETCH : 1
  const o2: Vec3 = [o[0], o[1], o[2] / s]
  const d2: Vec3 = [d[0], d[1], d[2] / s]
  // All classes use the VERIFIED studio-hull rule (judge 2026-12-07: margin rule applied to standing in this
  // PR, replacing the known-unfaithful raw slab clip; the calibrated slab pins were re-derived, before/after
  // listed in the PR). Standing onehanded uses the dump-derived STANDING_ONEHANDED table (hitbox-bones-standing,
  // the dumped idle pose: the hand-fitted baked table absorbed the missing margin into its box fit, which
  // double-counts under the verified rule). A ducked victim of a class with no crouch dump (elite, off the
  // arena) keeps the z-stretch approximation on its baked table; gameplay standing bodies with gait use the
  // live-pose hull rule already.
  if (!crouch) {
    if (!ducked && (pose ?? DEFAULT_POSE) === 'onehanded')
      return traceBoneBoxes(o, d, STANDING_ONEHANDED, SV_CLIENTTRACE, skipBones, contract)
    return traceBoneBoxes(
      o2,
      d2,
      BONE_BOXES_BY_POSE[pose ?? DEFAULT_POSE],
      SV_CLIENTTRACE,
      skipBones,
      contract,
    )
  }
  return traceBoneBoxes(o, d, crouchBoxes(tables, duckFrame), SV_CLIENTTRACE, skipBones, contract)
}

/**
 * The engine's studio-hull line trace against a raw bone-box set (the hitbox-bones tables): the same
 * 6-plane-hull rule as traceLiveHull (judge 2026-12-07, VERIFIED expansion rule) - each hitbox's planes
 * push out by |n . size| along their world normals with size the (svct/2) cube, DIST_EPSILON the
 * signed-distance crosspoint offset along the plane normal. Per-hitbox copy condition:
 * i == 0 || allsolid || startsolid || fraction < current, hitgroup set unconditionally; a start inside
 * a box registers with fraction 1 and no clip. `expand` is the sv_clienttrace value; the hull half-size
 * is expand / 2.
 */
export function traceBoneBoxes(
  o: Vec3,
  d: Vec3,
  boxes: readonly BoneBox[],
  expand: number,
  skipBones?: ReadonlySet<number>,
  contract?: MissContract,
): { t: number; group: HitGroup; bone: number; contains?: boolean } | null {
  const p1 = [o[0], o[1], o[2]]
  const p2 = p1.map((v, i) => (v as number) + BULLET_TRACE_LENGTH * (d[i] as number))
  let best: { fraction: number; group: HitGroup; bone: number; inside: boolean } | null = null
  let first = true
  for (const hb of boxes) {
    if (skipBones?.has(hb.bone)) continue
    const tr: HullTrace = { fraction: 1, startSolid: false, allSolid: true }
    hullCheck(hullPlanes(hb, expand / 2), 0, 0, 1, p1, p2, tr)
    if (first || tr.allSolid || tr.startSolid || tr.fraction < (best?.fraction ?? 1)) {
      best = {
        fraction: tr.fraction,
        group: hb.group,
        bone: hb.bone,
        inside: tr.allSolid || tr.startSolid,
      }
      first = false
    }
  }
  // Containment registration [R] (judge 12-08 source read, world.cpp SV_Move :1394-1442 /
  // SV_ClipToLinks :1256, per-hitbox loop :1085-1109): a containing box (startsolid/allsolid)
  // registers with fraction 1.0 and the hitgroup of the LAST containing box (the copy condition
  // above replaces unconditionally). The hit materializes at the OUTER trace's stop - the
  // registration's fraction rescales by the world fraction (SV_Move :1440) - so the distance is
  // the caller's range bound, never 0. `contains` marks the registration: the caller applies the
  // world stop, and pure containment with no world stop in range (fraction 1.0 x 1.0) is a MISS
  // (cbase.cpp:1244, row 1.327). Pinned by the vc c1 cells (segment start inside bone 40 -> legs
  // hit at the world floor, 20.23803). The old t=0 read dropped the segment's falloff step
  // (divergence caught by the vc re-pin, ledger via parity).
  if (best?.inside)
    return {
      t: best.fraction * BULLET_TRACE_LENGTH,
      group: best.group,
      bone: best.bone,
      contains: true,
    }
  if (best && best.fraction < 1)
    return { t: best.fraction * BULLET_TRACE_LENGTH, group: best.group, bone: best.bone }
  if (contract && boxes.length > 0 && !skipBones?.has((boxes[0] as BoneBox).bone)) {
    contract.missGroup = (boxes[0] as BoneBox).group
    contract.missBone = (boxes[0] as BoneBox).bone
  }
  return null
}

/** Distance the bullet jumps past a flesh hit before retracing (FireBullets3 vecSrc = hit + dir x 42). [R] */
const PLAYER_PASS_JUMP = 42

/**
 * Is the (body-frame) point inside any of the body's per-bone hitboxes? The knife's LINE trace
 * startsolid case (wpn_knife.cpp Stab: a trace that starts inside the victim returns frac 1.0 -
 * a whiff, rig-verified 2026-12-06, stab-y180-contact.md d24). Same bone-space transform and
 * ducked z-scale as traceHitboxes.
 */
export function hitboxContains(
  o: Vec3,
  ducked: boolean,
  pose?: AimPose,
  duckFrame?: number,
): boolean {
  const tables = CROUCH_TABLES[pose ?? DEFAULT_POSE]
  const crouch = ducked && tables !== undefined && !hitboxSwitches.standingWhenDucked
  const s = ducked && !crouch ? DUCK_Z_STRETCH : 1
  const oz = o[2] / s
  for (const hb of crouch
    ? crouchBoxes(tables, duckFrame)
    : !ducked && (pose ?? DEFAULT_POSE) === 'onehanded'
      ? STANDING_ONEHANDED
      : BONE_BOXES_BY_POSE[pose ?? DEFAULT_POSE]) {
    const px = o[0] - hb.t[0]
    const py = o[1] - hb.t[1]
    const pz = oz - hb.t[2]
    const bx = hb.r[0] * px + hb.r[1] * py + hb.r[2] * pz
    const by = hb.r[3] * px + hb.r[4] * py + hb.r[5] * pz
    const bz = hb.r[6] * px + hb.r[7] * py + hb.r[8] * pz
    // VERIFIED margin rule (judge 2026-12-07) for the startsolid contains check, all classes: the bone-space
    // AABB expands per axis by (svct/2) * colsum_a |R|, i.e. half the row sum of |hb.r| (rows are R^T).
    const e = [0, 1, 2].map(
      (a) =>
        (SV_CLIENTTRACE / 2) *
        (Math.abs(hb.r[3 * a] as number) +
          Math.abs(hb.r[3 * a + 1] as number) +
          Math.abs(hb.r[3 * a + 2] as number)),
    )
    if (
      bx >= (hb.min[0] as number) - (e[0] as number) &&
      bx <= (hb.max[0] as number) + (e[0] as number) &&
      by >= (hb.min[1] as number) - (e[1] as number) &&
      by <= (hb.max[1] as number) + (e[1] as number) &&
      bz >= (hb.min[2] as number) - (e[2] as number) &&
      bz <= (hb.max[2] as number) + (e[2] as number)
    )
      return true
  }
  return false
}

/** iPenetrationPower after a non-BSP entity hit (cbase.cpp: iPenetrationPower = 42). */
const PLAYER_PASS_POWER = 42

/** Materials whose FireBullets3 switch case does not assign flDamageModifier (concrete, dirt = default case). */
const KEEPS_MODIFIER: ReadonlySet<string> = new Set(['concrete', 'dirt'])

const LIVE_GROUP: Record<number, HitGroup> = {
  1: 'head',
  2: 'chest',
  3: 'stomach',
  4: 'arms',
  5: 'arms',
  6: 'legs',
  7: 'legs',
}
/**
 * The live pose boxes for a body, or null when the body is not on the live path (no gait, a class
 * without a dumped grid, or ducked OUTSIDE a flinch). Judge 12-08 (player.cpp:2937-2968: no FL_DUCKING
 * branch on flinch selection): ducked victims play the STANDING flinch sequences, so a ducked victim
 * takes the live path while a flinch runs (painSeq 99/100); outside a flinch it keeps the crouch
 * tables / disclosed z-stretch placeholder in traceHitboxes. Faithful quirk (ledger): the abs box
 * stays the ducked 50 while the standing flinch head hitbox can poke above it.
 */
export function liveBoxes(b: Body): PoseBox[] | null {
  const pc = b.pose ?? DEFAULT_POSE
  const cls = pc === 'dualpistols' ? 'elite' : pc
  if (
    !b.gait ||
    (b.ducked && b.painSeq !== 99 && b.painSeq !== 100) ||
    (cls !== 'onehanded' && cls !== 'rifle' && cls !== 'knife' && cls !== 'elite')
  )
    return null
  const g = b.gait
  return poseBoxes(
    g.b0,
    g.b1,
    g.yaw,
    g.anglesX,
    g.seq,
    b.painSeq === 100 ? 'headFlinch' : b.painSeq === 99 ? 'flinch' : cls,
    b.aimFrame ?? 0,
    // Anchor at the body's LIVE origin (judge 12-08, r_studio.cpp:817/:778 poses FL_CLIENT players from
    // pev origin): the origin is the hull centre - +36 standing or mid-transition, +18 once the ducked
    // flag is set (the origin steps -18 at the flip, pm_shared.cpp:2175-2183). Never a baked +36.
    b.ducked ? 18 : 36,
  )
}

export interface ShotHit {
  kind: 'none' | 'world' | 'player'
  dist: number
  target?: number
  group?: HitGroup
  /** Present only when the shot passed through at least one wall before hitting the player. */
  path?: ShotPath
  /** Player hits: ray distance from the shot origin to the hitbox exit (the next segment's falloff origin). */
  exit?: number
}

export interface MultiShot {
  /** Player hits in order along the ray (each may carry its wall prefix in `path`). */
  hits: ShotHit[]
  /** Where the ray stopped: the world, nothing, or a body it could not pass. */
  terminal: ShotHit
}

export function traceShot(
  world: RayWorld,
  origin: Vec3,
  dir: Vec3,
  bodies: Body[],
  skipId: number,
  maxDist = 8192,
  pen?: PenSpec,
): ShotHit {
  const r = traceShotMulti(world, origin, dir, bodies, skipId, maxDist, pen)
  return r.hits[0] ?? r.terminal
}

/** Share of a segment's remaining reach kept after a wall / after a player pass (1.169 per-segment model). */
const WALL_REACH_KEEP = 0.5
const PLAYER_REACH_KEEP = 0.75

/**
 * Row 1.119: like traceShot, but a bullet with penetration count left passes through an ENEMY
 * player and keeps tracing: every player hit is returned in order. Rig-VERIFIED (builder FF-off
 * two-target ladder 12-03, binary wins over the source read): the bullet STOPS at a friendly
 * body listed in `blockIds` - no damage, no pass count, no post-teammate segments (row 1.88).
 * Each enemy pass consumes one count, like a wall surface [R]. A passed hitbox is never re-hit
 * (convex box: one interval per ray), but the same player's OTHER boxes stay live -
 * the rig's 1.106 double-hit was legs then chest of one player.
 */
export function traceShotMulti(
  world: RayWorld,
  origin: Vec3,
  dir: Vec3,
  bodies: Body[],
  skipId: number,
  maxDist = 8192,
  pen?: PenSpec,
  blockIds?: ReadonlySet<number>,
): MultiShot {
  let src: Vec3 = origin
  let travelled = 0 // total distance along the ray from origin
  let count = pen?.count ?? 1
  // Per-segment model: the segment's reach shrinks after every hit (x0.5 wall, x0.75 player) and the
  // penetration-distance gate looks at ONE segment's length, not a running total.
  let reach = maxDist
  // Source iPenetrationPower is ONE variable, int-multiplied in place at every wall (cbase.cpp:1387-1408).
  let power = pen?.power ?? 0
  // flDamageModifier is one stateful variable (cbase.cpp:1330 init 0.5): only metal, grate, vent, tile,
  // computer and wood assign it; concrete, dirt and the default case keep the last value (row 1.168).
  let dmgModifier = 0.5
  const walls: PenWall[] = []
  const hits: ShotHit[] = []
  const passed = new Map<number, Set<number>>() // bodyId -> bones the bullet already went through
  for (;;) {
    const remaining = reach
    // Rig-VERIFIED (#71, corrected 20261203): a segment starting inside solid ignores the
    // containing solid - no second hit, no second dmgMod, no pen cost - and keeps tracing to its
    // endpoint, so entities beyond take the chained damage. March out of the solid explicitly and
    // trace from there; distances keep measuring from the segment start (skip offsets them back).
    // Bodies inside the containing solid are skipped (the retrace starts past its exit face), and
    // a sub-2u air gap inside the march reads as continuous solid (march granularity).
    let traceFrom = src
    let skip = 0
    if (world.inside?.(src)) {
      const out = marchOutOfSolid(world.inside.bind(world), src, dir, remaining)
      if (out === null) return { hits, terminal: { kind: 'none', dist: maxDist } } // never leaves the solid
      skip = out
      traceFrom = [src[0] + dir[0] * skip, src[1] + dir[1] * skip, src[2] + dir[2] * skip]
    }
    const surf = world.surface
      ? world.surface(traceFrom, dir, remaining - skip)
      : (() => {
          const d = world.raycast(traceFrom, dir, remaining - skip)
          return d === Number.POSITIVE_INFINITY
            ? null
            : { dist: d, material: DEFAULT_MATERIAL, inset: 0 }
        })()
    const worldDist = surf ? skip + surf.dist : Number.POSITIVE_INFINITY
    let best: ShotHit | null = null
    let bestBone = -1
    // Bodies are bounded by the same maxDist as the world trace (a weapon's range caps every hit).
    let bestT = Math.min(worldDist, remaining)
    for (const b of bodies) {
      if (!b.alive || b.id === skipId) continue
      const live = liveBoxes(b)
      let hit: { t: number; group: HitGroup; bone: number; contains?: boolean } | null
      if (live) {
        // Live pose: the boxes already carry the gait rotation, so the ray is only translated to the feet.
        const lh = traceLiveHull(
          live,
          [traceFrom[0] - b.pos[0], traceFrom[1] - b.pos[1], traceFrom[2] - b.pos[2]],
          dir,
          undefined,
          undefined,
          passed.get(b.id),
        )
        hit = lh
          ? {
              t: lh.t,
              group: LIVE_GROUP[lh.group] ?? 'chest',
              bone: lh.bone,
              contains: lh.contains,
            }
          : null
        if (skip > 0) {
          // Containment keys on the ORIGINAL vecSrc (judge 12-08, same rule as the table branch below):
          // the engine's studio sweep starts at vecSrc; a box entered at the marched-out exit face is a
          // normal entry clip at the face, not a containment registration. Re-evaluate at src after any
          // march: src contained -> the containment registration below; src clear but the marched origin
          // inside a box -> a normal entry hit at the exit face (t = skip from src); the marched trace's
          // own clip results are unchanged otherwise.
          const lhSrc = traceLiveHull(
            live,
            [src[0] - b.pos[0], src[1] - b.pos[1], src[2] - b.pos[2]],
            dir,
            undefined,
            undefined,
            passed.get(b.id),
          )
          if (lhSrc?.contains)
            hit = {
              t: lhSrc.t,
              group: LIVE_GROUP[lhSrc.group] ?? 'chest',
              bone: lhSrc.bone,
              contains: true,
            }
          else if (hit?.contains) hit = { t: 0, group: hit.group, bone: hit.bone }
        }
      } else {
        const lr = toBodyFrame(b, traceFrom, dir)
        hit = traceHitboxes(lr.o, lr.d, b.ducked, b.pose, passed.get(b.id), b.duckFrame)
        if (skip > 0) {
          // Containment keys on the ORIGINAL vecSrc (judge 12-08: the engine's studio sweep starts
          // at vecSrc; a box entered at the marched-out exit face is a normal entry clip at the
          // face, not a containment registration - the pen-distance jittered lines, wall jump +
          // march-out landing inside the target's box). Re-evaluate at src after any march: src
          // contained -> the containment registration below; src clear but the marched origin
          // inside a box -> a normal entry hit at the exit face (t = skip from src); the marched
          // trace's own clip results are unchanged otherwise.
          const sr = toBodyFrame(b, src, dir)
          const srcHit = traceHitboxes(sr.o, sr.d, b.ducked, b.pose, passed.get(b.id), b.duckFrame)
          if (srcHit?.contains) hit = srcHit
          else if (hit?.contains) hit = { t: 0, group: hit.group, bone: hit.bone }
        }
      }
      if (hit?.contains) {
        // Containment registration [R] (judge 12-08, world.cpp SV_Move :1394-1442): the entity
        // sweep is bounded to [start, world endpos] and the registration's within-range fraction
        // (1.0 for pure containment) rescales by the WORLD fraction, so the victim is hit with
        // the containing bone's group at the OUTER trace's stop. SV_ClipToLinks (:1256): a
        // startsolid registration replaces unconditionally. No world stop within the segment's
        // reach = fraction 1.0 x 1.0 = no damage (cbase.cpp:1244, row 1.327), and the
        // registration keys on bone-box containment only - never the player hull (edge rule b).
        if (worldDist <= remaining) {
          best = { kind: 'player', dist: travelled + worldDist, target: b.id, group: hit.group }
          bestBone = hit.bone
        }
      } else if (hit && hit.t + skip < bestT) {
        bestT = hit.t + skip
        best = { kind: 'player', dist: travelled + hit.t + skip, target: b.id, group: hit.group }
        bestBone = hit.bone
      }
    }
    if (best) {
      if (walls.length) best.path = { walls: [...walls], finalDist: bestT }
      hits.push(best)
      // FF-off friendly body (rig 12-03): the bullet ENDS here - the hit is reported but no pass
      // count is spent and no further segment is traced.
      if (blockIds?.has(best.target as number)) return { hits, terminal: best }
      const canPass = pen && count > 1
      if (!canPass) return { hits, terminal: best }
      // The distance gate applies to a player hit as to a wall: the hit lands, then a segment longer
      // than the gate (strictly) ends the bullet. [R] source-read (1.169 judge ruling 12-05)
      if (best.dist - travelled > (pen.distance ?? 0)) return { hits, terminal: best }
      count-- // a player pass costs one trace, like a wall [R]; no distance-budget charge
      reach = (reach - (best.dist - travelled)) * PLAYER_REACH_KEEP
      // Non-BSP entity hit: iPenetrationPower = 42, flDamageModifier = 0.75, kept for later walls (row 1.168).
      power = PLAYER_PASS_POWER
      dmgModifier = PLAYER_PASS_MULT
      const pb = passed.get(best.target as number) ?? new Set<number>()
      pb.add(bestBone)
      passed.set(best.target as number, pb)
      // Source FireBullets3 (cbase.cpp): after a non-BSP entity hit the next segment starts at the hit
      // point + 42 along the ray (never the box exit). The 42u jump advances past the hit bone's box;
      // the same body can be hit again on a different bone (armed poses), so passed is tracked per
      // bone, not per body.
      const adv = best.dist - travelled + PLAYER_PASS_JUMP
      best.exit = travelled + adv
      travelled += adv
      if (reach <= 0) return { hits, terminal: { kind: 'none', dist: maxDist } }
      src = [src[0] + dir[0] * adv, src[1] + dir[1] * adv, src[2] + dir[2] * adv]
      continue
    }
    if (!surf) return { hits, terminal: { kind: 'none', dist: maxDist } }
    const hitAt = travelled + skip + surf.dist
    // Pen count is the number of traces a bullet may start: a wall passes only while another trace remains.
    if (!pen || count <= 1) return { hits, terminal: { kind: 'world', dist: hitAt } }
    const mat = MATERIALS[surf.material]
    power = penetrationJump(power, surf.material) // decays cumulatively; the forward jump is the decayed power
    if (!KEEPS_MODIFIER.has(surf.material)) dmgModifier = mat.dmgMod
    const jump = power
    // The march-out skip costs NO pen budget (literal #71 rule: the containing solid is ignored,
    // as if the segment started at the exit face). [U] unmeasured in the rig runs.
    if (skip + surf.dist > (pen.distance ?? 0))
      return { hits, terminal: { kind: 'world', dist: hitAt } }
    reach = (reach - (skip + surf.dist)) * WALL_REACH_KEEP
    count--
    const adv = skip + surf.dist + surf.inset + jump
    walls.push({ dist: skip + surf.dist, dmgMod: dmgModifier, exitDist: travelled + adv })
    travelled += adv
    if (reach <= 0) return { hits, terminal: { kind: 'none', dist: maxDist } }
    src = [src[0] + dir[0] * adv, src[1] + dir[1] * adv, src[2] + dir[2] * adv]
  }
}

/**
 * Per-hit base damage (before hit-group and armor) along a multi-body shot, row 1.119.
 * The source keeps iCurrentDamage as an int: after each hit it does *= 0.75 (flesh pass), which
 * TRUNCATES, and the next hit applies rangeMod^(seg/500) with seg the length of THAT segment only
 * (FireBullets3) - per-segment, measured from the previous hit's exit point. floor(31 x 0.75) = 23
 * then floor(23 x 0.97^(seg/500)) = 22 reproduces the rig's 31 -> 22 (row 1.106) exactly. Walls
 * keep their VERIFIED per-segment travel losses and reset the falloff origin to the wall exit;
 * a player hit's own exit (`exit`, the hitbox exit face) becomes the next segment's origin.
 * `od` is the origin-to-victim distance (VERIFIED falloff distance for wall-free shots); trace
 * distance takes over once a wall passed. Builder's two-body rig ladder (12-03) CONFIRMED
 * per-segment + trunc-before-hitgroup: deagle head at 307.3u = trunc(54 x 0.81^0.6146) x 4 = 188
 * exactly; leg through a second body after a 796u gap = 18.75 exactly (47 -> x0.75 -> gap
 * falloff -> trunc 25 -> x0.75); the cumulative origin-distance model is refuted. Still open:
 * the trunc-after-x0.75 sub-question (800/1000u geometry, 25 vs 26) - needs two floor spots
 * ~200u apart.
 */
export function chainBaseDamages(
  base: number,
  rangeMod: number,
  hits: { od: number; dist: number; exit?: number; path?: ShotPath }[],
  linearRange?: number,
): number[] {
  // Buckshot (row 1.158, cbase.cpp:1117-1120 / 1236-1238): int((1 - d/range) x damage), linear to 0 at the
  // range cap, no penetration; the hit-group multiplier and armor apply after this truncation.
  if (linearRange !== undefined) {
    return hits.map((h) => Math.max(0, Math.floor((1 - h.od / linearRange) * base)))
  }
  let dmg = base
  let wallIx = 0
  let falloffOrigin = 0
  const out: number[] = []
  hits.forEach((h, k) => {
    // The flesh-pass multiply truncates (int iCurrentDamage): floor lands HERE, before falloff.
    if (k > 0) dmg = Math.floor(dmg * PLAYER_PASS_MULT)
    const walls = h.path?.walls ?? []
    for (; wallIx < walls.length; wallIx++) {
      const w = walls[wallIx] as PenWall
      dmg = Math.floor(dmg * rangeMod ** (w.dist / 500))
      dmg = Math.floor(dmg * w.dmgMod)
      falloffOrigin = w.exitDist
    }
    const seg = (walls.length ? h.dist : h.od) - falloffOrigin
    dmg = Math.floor(dmg * rangeMod ** (seg / 500))
    out.push(dmg)
    if (h.exit !== undefined) falloffOrigin = h.exit // next segment measures from this hit's exit
  })
  return out
}

/**
 * Distance from `src` along `dir` to the first point outside solid: 2u march to bracket the exit,
 * then bisection to 1/16u. Null when the ray stays in solid for the whole `maxDist`.
 */
function marchOutOfSolid(
  inside: (p: Vec3) => boolean,
  src: Vec3,
  dir: Vec3,
  maxDist: number,
): number | null {
  const at = (d: number): Vec3 => [src[0] + dir[0] * d, src[1] + dir[1] * d, src[2] + dir[2] * d]
  let lo = 0
  let hi = -1
  for (let d = 2; d <= maxDist; d += 2) {
    if (!inside(at(d))) {
      hi = d
      break
    }
    lo = d
  }
  if (hi < 0) return null
  for (let i = 0; i < 5; i++) {
    const mid = (lo + hi) / 2
    if (inside(at(mid))) lo = mid
    else hi = mid
  }
  // Nudge past the face: on the exact boundary the box slab test reports a t=0 hit.
  const out = hi + 0.03125
  return out > maxDist ? null : out
}

/** Range falloff with floor quantization, hit group, then armor (reference TakeDamage shape; floor placement VERIFIED by harness D-rows). Mutates armor; returns health damage. */
export function computeDamage(
  w: WeaponDef,
  group: HitGroup,
  dist: number,
  victim: Pick<Body, 'armor' | 'helmet'>,
  baseDamage: number = w.damage,
  rangeMod: number = w.rangeMod,
  path?: ShotPath,
): { health: number; armorLoss: number; flinchDamage: number } {
  // VERIFIED (harness D-rows): the reference floors AFTER range scaling, BEFORE the hit-group multiplier
  // Divisor 500 and traveled-distance basis: SOURCE-verified, the reference server's FireBullets3 (dlls/cbase.cpp:1432) iCurrentDamage *= Q_pow(flRangeModifier, flCurrentDistance / 500). The rig ladders are consistent with it but do not discriminate 500 from 512.
  // Through walls: per-segment int truncation (VERIFIED, issue #5 comment 7376842580): travel loss and dmgMod floor at each step, hit group last.
  const stages = path?.walls.length ? penetrationChain(baseDamage, rangeMod, path) : null
  let dmg =
    (stages
      ? (stages[stages.length - 1] as number)
      : Math.floor(baseDamage * rangeMod ** (dist / 500))) * HIT_MULT[group]
  // Flinch reads the float damage after the multiplier, before any int truncation (issue #32: stomach 38.75 -> -3.875).
  const flinchDamage = dmg
  let armorLoss = 0
  const armored = victim.armor > 0 && (group !== 'head' || victim.helmet)
  if (armored) {
    const toHealth = dmg * w.armorRatio
    let loss = (dmg - toHealth) * 0.5
    let health = toHealth
    if (loss > victim.armor) {
      loss = victim.armor
      health = dmg - loss * 2
    }
    armorLoss = loss
    dmg = health
  }
  // The reference passes int(flDamage) to the health path after the hit-group multiplier, armored or not
  // (issues #30 armored, #32 unarmored: stomach 38.75 -> 38, legs 23.25 -> 23). Armor stays float.
  return { health: Math.trunc(dmg), armorLoss, flinchDamage }
}

/**
 * Victim view punch for a bullet hit (issue #18; rules in docs/fidelity/damage-victim-effects.md), in the reference
 * convention (punch.x negative = view kicked up). Input is the PRE-ARMOR post-hitgroup FLOAT damage
 * (`computeDamage().flinchDamage`), and armor only decides WHETHER it happens:
 * - chest/stomach: x = -0.1 x dmg, clamp -4 (VERIFIED, rig chest 22.99 -> -2.299, stomach 38.75 -> -3.874), only when
 *   the victim has NO kevlar equipped before the shot (armor > 0 suppresses it whatever the remaining value: the shot
 *   that zeroes the pool does not flinch, the next one does). No roll.
 * - head, no helmet: x = -0.5 x dmg clamp -12; z = dmg x uniform(-1, 1) clamp +/-9 ([R] constants, builder-confirmed).
 *   `draw` supplies the uniform(-1, 1) and is called for head hits only. A helmet suppresses it.
 * - legs/arms: none (player.cpp LEFTARM/RIGHTARM and LEFTLEG/RIGHTLEG assign no punch).
 * Returns the components the reference ASSIGNS (a chest hit assigns x only), or null for no flinch.
 */
export function victimFlinch(
  group: HitGroup,
  floatDamage: number,
  victim: Pick<Body, 'armor' | 'helmet'>,
  draw: () => number,
): { x: number; z?: number } | null {
  if (group === 'legs' || group === 'arms') return null
  if (group === 'head') {
    if (victim.helmet) return null
    const z = floatDamage * draw()
    return { x: -Math.min(floatDamage * 0.5, 12), z: Math.max(-9, Math.min(9, z)) }
  }
  if (victim.armor > 0) return null
  return { x: -Math.min(floatDamage * 0.1, 4) }
}

/**
 * Row 1.130: ShouldDoLargeFlinch (reference player.cpp:9372-9393, verbatim judge source-read).
 * No random roll: a ducking victim (FL_DUCKING, the lagging `ducked` flag) never large-flinches -
 * the gate IS the source's FL_DUCKING early-return (player.cpp:9374-9376, judge 12-08 CLOSED:
 * source and rig capture cv-awp-s1 agree). A ducked victim hit by a large-flinch weapon takes the
 * small branch: zero knockback, velocity modifier 0.5 (TakeDamageImpulse(pAttack, 0.0f, 0.5f),
 * player.cpp:1232-1256, :10987-10994), standing small-flinch sequences (row 1.327). The gate reads
 * the lagging flag, so a MID-TRANSITION victim still large-flinches WITH knockback. A leg hit
 * (left or right) never large-flinches; otherwise the large branch requires the attacker's active
 * weapon to be one of the listed hit-by rifles, shotguns, snipers or the Deagle.
 */
export const LARGE_FLINCH_WEAPONS: ReadonlySet<string> = new Set([
  'scout',
  'aug',
  'sg550',
  'galil',
  'famas',
  'awp',
  'm3',
  'm4a1',
  'g3sg1',
  'deagle',
  'sg552',
  'ak47',
])

export function shouldDoLargeFlinch(ducked: boolean, group: HitGroup, weaponId: string): boolean {
  if (ducked) return false
  if (group === 'legs') return false
  return LARGE_FLINCH_WEAPONS.has(weaponId)
}

/** Full velocity length below which the large-flinch branch applies its impulse (player.cpp:1245). */
export const LARGE_FLINCH_SPEED_GATE = 300
/** Large-flinch knockback force (u/s) along victim-minus-attacker (stock value, player.cpp:1250). */
export const LARGE_FLINCH_KNOCKBACK = 170
/** Large-flinch velocity modifier. */
export const LARGE_FLINCH_VEL_MOD = 0.65
/** Small-hit velocity modifier (no large flinch): no knockback, recovery starts at 0.5. */
export const SMALL_HIT_VEL_MOD = 0.5

/**
 * Row 1.130: CBasePlayer::TakeDamageImpulse. A nonzero knockback force adds
 * normalize(victim.origin - attacker.origin) * force to the victim velocity (3D); a nonzero
 * modifier is assigned (0 means "leave the current modifier unchanged"). The reference
 * Normalize of a zero-length vector returns (0,0,1); matched here.
 */
export function takeDamageImpulse(
  attackerPos: Vec3,
  victimPos: Vec3,
  victimMove: { vel: Vec3; velMod: number },
  knockbackForce: number,
  velModifier: number,
): void {
  if (knockbackForce !== 0) {
    const dx = victimPos[0] - attackerPos[0]
    const dy = victimPos[1] - attackerPos[1]
    const dz = victimPos[2] - attackerPos[2]
    const len = Math.hypot(dx, dy, dz)
    const dir: Vec3 = len > 0 ? [dx / len, dy / len, dz / len] : [0, 0, 1]
    victimMove.vel[0] += dir[0] * knockbackForce
    victimMove.vel[1] += dir[1] * knockbackForce
    victimMove.vel[2] += dir[2] * knockbackForce
  }
  if (velModifier !== 0) victimMove.velMod = velModifier
}

/**
 * Fall damage for a landing at `fallVelocity` u/s (positive = downward). VERIFIED (issue #21, reference server):
 * nothing at or under 500 u/s, then (v - 500) x (100/600) x 1.25. Not reduced by armor. Unrounded, as the reference.
 */
export function fallDamage(fallVelocity: number): number {
  if (fallVelocity <= FALL_SAFE_VELOCITY) return 0
  return (fallVelocity - FALL_SAFE_VELOCITY) * FALL_DAMAGE_SCALE
}
