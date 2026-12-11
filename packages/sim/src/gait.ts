import type { Vec3 } from './vec'

/**
 * Per-player gait state (row 1.94 pose path). Port of the reference dll's CBasePlayer::StudioEstimateGait,
 * CalculateYawBlend, StudioPlayerBlend and CalculatePitchBlend (dlls/player.cpp:9004-9179),
 * run once per tick from StudioProcessGait (PostThink end, :5520). [R] source, the fixes flag build
 * (the |diff| < 0.1 zeroing reads the float diff, not its int truncation).
 *
 * The model is rotated by gaitYaw, not by the view yaw, and the aim pose is picked by blend0/blend1.
 * Consumers (damage.ts toBodyFrame, pose blend) are NOT wired yet: they wait for the measured pose tables.
 *
 * Unmeasured: m_flYawModifier has no initializer in the source (engine-zeroed private data), so it
 * starts at 0 and the stationary turn is frozen until a latch value (0.05 within +-5, 3.5 beyond +-90)
 * is seen. The moving branch ships [R] (no walking-victim bone dump). Origin is the sim's feet
 * position (the source's pev->origin is the hull centre; only the 5 u/s speed gate and the xy
 * direction are used, and the hull-centre offset is constant while standing).
 */
export interface GaitState {
  /** m_flGaityaw, degrees. */
  yaw: number
  /** m_flGaitMovement: distance moved this tick (0 when stationary). */
  movement: number
  /** m_flYawModifier. */
  yawModifier: number
  /** m_prevgaitorigin. */
  prevOrigin: Vec3
  /** The air gait latch: a ground jump keys the gait sequence to the model's hop/leap sequence (6)
   * and it HELDS until landing - the reference's idle/walk re-select requires FL_ONGROUND
   * (player.cpp:2721-2729 of the pinned oracle source); the ground table runs only while the
   * sequence is neither hop nor leap (player.cpp:3133). Set on the applied ground jump
   * (player.cpp:4503-4527: button edge, on ground), cleared on the first grounded gait step. */
  airLatch: boolean
  /** A flinch landed while the air latch was up AND the victim was airborne with xy velocity: the
   * flinch overwrote m_Activity, so the HOP/LEAP guard no longer protects the latch
   * (player.cpp:2764-2766), but PostThink dispatches no SetAnimation call to an airborne mover
   * (player.cpp:5455-5466), so the hop gait survives the flinch itself [R]. The next dispatch
   * rewrites it: landing (the PostThink grounded dispatch, player.cpp:5457-5463; the 5439 PLAYER_WALK call is gated on fall velocity, not the general rule) or an
   * xy-zero tick (the PLAYER_IDLE dispatch, player.cpp:5463-5465). */
  airFlinch: boolean
  /** pev->blending[0]: aim yaw blend, 0..255. */
  blend0: number
  /** m_flYaw: the UNtruncated yaw blend (blend_yaw before int64). The studio setup blends the aim pose with this value (GetPlayerYaw, player.cpp:9236); pev->blending[0] is its truncation. */
  yawBlendF: number
  /** pev->blending[1]: aim pitch blend, 0..255. */
  blend1: number
  /**
   * pev->gaitsequence as STATE: changed only at a SetAnimation dispatch, never recomputed live.
   * PostThink dispatches PLAYER_WALK to a grounded xy mover, PLAYER_IDLE when xy is zero (even
   * airborne), and NOTHING to an airborne mover with xy velocity - the value HOLDS there
   * (player.cpp:5457-5464). Set by applyJumpGait (HOP) and dispatchGaitSeq; read for the box pose.
   */
  gaitseq: number
}

/** Player::Spawn reset (player.cpp:5795-5798). */
export const newGaitState = (): GaitState => ({
  yaw: 0,
  movement: 0,
  yawModifier: 0,
  airLatch: false,
  airFlinch: false,
  prevOrigin: [0, 0, 0],
  blend0: 0,
  yawBlendF: 0,
  blend1: 0,
  gaitseq: 1, // ACT_IDLE: a grounded speed-0 spawn selects idle at the first dispatch
})

const clampDt = (dt: number): number => (dt < 0 ? 0 : dt > 1 ? 1 : dt)
const trunc = Math.trunc

/** StudioEstimateGait (:9004-9111). Mutates yaw/movement/yawModifier/prevOrigin. */
export function estimateGait(s: GaitState, origin: Vec3, viewYaw: number, dtIn: number): void {
  const dt = clampDt(dtIn)
  if (dt === 0) {
    s.movement = 0
    return
  }
  let vx = origin[0] - s.prevOrigin[0]
  let vy = origin[1] - s.prevOrigin[1]
  const vz = origin[2] - s.prevOrigin[2]
  s.prevOrigin = [origin[0], origin[1], origin[2]]
  s.movement = Math.hypot(vx, vy, vz)
  if (s.movement / dt < 5) {
    s.movement = 0
    vx = 0
    vy = 0
  }
  if (!vx && !vy) {
    let diff = viewYaw - s.yaw
    let flYaw = diff % 360
    diff = diff - trunc(diff / 360) * 360
    if (diff > 180) diff -= 360
    if (diff < -180) diff += 360
    if (flYaw < -180) flYaw += 360
    else if (flYaw > 180) flYaw -= 360
    if (flYaw > -5 && flYaw < 5) s.yawModifier = 0.05
    if (flYaw < -90 || flYaw > 90) s.yawModifier = 3.5
    if (dt < 0.25) diff *= dt * s.yawModifier
    else diff *= dt
    if (Math.abs(diff) < 0.1) diff = 0
    s.yaw += diff
    s.yaw -= trunc(s.yaw / 360) * 360
    s.movement = 0
  } else {
    s.yaw = (Math.atan2(vy, vx) * 180) / Math.PI
    if (s.yaw > 180) s.yaw = 180
    if (s.yaw < -180) s.yaw = -180
  }
}

/** StudioPlayerBlend + CalculatePitchBlend (:9087-9120). anglesX is pev->angles.x = v_angle.x / -3. */
export function pitchBlend(anglesX: number): number {
  const range = trunc(Math.fround(Math.fround(anglesX) * 3))
  if (range <= -45) return 255
  if (range >= 45) return 0
  return trunc(Math.fround((45 - range) * Math.fround(255 / 90)))
}

/** CalculateYawBlend (:9124-9179), after estimateGait. May flip yaw/movement by 180 when moving. */
export function yawBlend(s: GaitState, viewYaw: number): number {
  let flYaw = (viewYaw - s.yaw) % 360
  if (flYaw < -180) flYaw += 360
  else if (flYaw > 180) flYaw -= 360
  if (s.movement !== 0) {
    if (flYaw > 120) {
      s.yaw -= 180
      s.movement = -s.movement
      flYaw -= 180
    } else if (flYaw < -120) {
      s.yaw += 180
      s.movement = -s.movement
      flYaw += 180
    }
  }
  flYaw = (flYaw / 90) * 128 + 127
  if (flYaw > 255) flYaw = 255
  else if (flYaw < 0) flYaw = 0
  return 255 - flYaw
}

/**
 * One StudioProcessGait tick (the gait-frame advance is animation-only and not ported).
 * viewYaw = pev->angles.y; viewPitch = v_angle.x (positive down), so pev->angles.x = -viewPitch / 3.
 */
export function stepGait(
  s: GaitState,
  origin: Vec3,
  viewYaw: number,
  viewPitch: number,
  dt: number,
  onGround = true,
): void {
  // Landing ends the air latch: the next grounded frame re-selects from the ground table
  // (player.cpp:2721-2727: FL_ONGROUND lets the idle/walk case switch the activity back).
  if (onGround) {
    s.airLatch = false
    s.airFlinch = false
  }
  estimateGait(s, origin, viewYaw, dt)
  s.yawBlendF = yawBlend(s, viewYaw)
  s.blend0 = trunc(s.yawBlendF)
  s.blend1 = pitchBlend(-viewPitch / 3)
}

/** model sequence numbers of the gait activities in urban.mdl (docs/hitbox-live-pose.md). */
export const GAITSEQ = { idle: 1, crouchIdle: 2, walk: 3, run: 4, crouchRun: 5, jump: 6 } as const

/**
 * The PostThink SetAnimation dispatch gate for pev->gaitsequence (player.cpp:5457-5464) [R]:
 * grounded with xy velocity -> PLAYER_WALK; xy zero -> PLAYER_IDLE (even airborne); an AIRBORNE
 * mover with xy velocity gets NO dispatch and the stored value HOLDS. The PLAYER_IDLE case holds
 * HOP/LEAP while m_Activity is still HOP/LEAP (player.cpp:2764-2770); a flinch overwrote
 * m_Activity (the airFlinch flag), so the flinch-exposed latch falls to ACT_WALK, whose tail
 * unconditionally writes WALK/RUN (player.cpp:2932-2934) before the guarded ground table
 * re-selects by ducking+speed (player.cpp:3133-3166). Run once per tick after stepGait (whose
 * onGround branch has already cleared the jump flags), so airLatch here implies airborne.
 *
 * One stored value cannot replace the flags: airborne after a flinch the oracle still reads 6
 * (the :3133 guard blocks until the next dispatch), identically to an unbroken latch - the two
 * differ only at the next xy-zero dispatch. airLatch/airFlinch carry that m_Activity bit, so
 * they stay; this adds only the hold (judge 12-09 gait-hold PR req 1).
 */
export function dispatchGaitSeq(
  s: GaitState,
  vel: Vec3,
  onGround: boolean,
  ducking: boolean,
): void {
  const xy = vel[0] !== 0 || vel[1] !== 0
  if (xy && !onGround) return // airborne with xy: no dispatch, the value holds
  if (!xy && !onGround && s.airLatch && !s.airFlinch) return // PLAYER_IDLE holds HOP while m_Activity is HOP
  s.gaitseq = gaitSequence(xy ? Math.hypot(vel[0], vel[1]) : 0, ducking, false)
}

/**
 * pev->gaitsequence as CBasePlayer::SetAnimation's tail selects it (player.cpp:3133-3170), grounded case:
 * ducking -> crouch (5) when speed2D != 0 else crouchidle (2); standing -> run (4) above 135, walk (3)
 * above 0, else idle (1). The hop/leap latch (seq 6/7, set only by an actual PLAYER_JUMP until landing)
 * is carried by the airLatch flag. Swim/ladder are not modelled. Selection happens at dispatches only
 * (dispatchGaitSeq); an airborne mover with xy velocity keeps the last dispatched value.
 */
export function gaitSequence(speed2D: number, ducking: boolean, airLatch = false): number {
  // The air latch outranks the whole ground table (player.cpp:3133: the table runs only when the
  // sequence is neither hop nor leap).
  if (airLatch) return GAITSEQ.jump
  if (ducking) return speed2D !== 0 ? GAITSEQ.crouchRun : GAITSEQ.crouchIdle
  if (speed2D > 135) return GAITSEQ.run
  if (speed2D > 0) return GAITSEQ.walk
  return GAITSEQ.idle
}
