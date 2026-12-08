/**
 * Server-side aim-animation phase (pev->frame) for the animated aim sequences (knife, dualpistols/elite: 31 frames), as
 * docs/hitbox-live-pose.md "Aim-frame phase" derives it from the reference dll. NOT wired into any hit box or damage path yet: it
 * is a pure state function so the phase can be pinned before the knife/elite grids (per-frame aim cells) exist in the repo.
 * Source: CBasePlayer::PostThink -> StudioFrameAdvance (animating.cpp:14-42): dt = time - animtime (0 when animtime was 0,
 * 0 when dt <= 0.001), frame += dt * m_flFrameRate * pev->framerate, wrapped by 256 when the sequence loops;
 * m_flFrameRate = fps * 256 / (numframes - 1) (animation.cpp:220-245); SetAnimation resets frame to 0 when the aim
 * sequence changes (player.cpp ~2813, 2836, 2851, 3108-3127). Hit box sampling index f = frame * (numframes - 1) / 256,
 * lerp or slerp between floor(f) and floor(f) + 1. [R] source-read; the rate is not yet confirmed against a per-frame dump.
 */

export type AimAnim = { readonly fps: number; readonly frames: number }

/** Animated aim sequences: knife 12 fps, dualpistols (elite) 10 fps, both 31 frames. */
export const AIM_ANIMS = {
  knife: { fps: 12, frames: 31 },
  elite: { fps: 10, frames: 31 },
} as const satisfies Record<string, AimAnim>
export type AimAnimKey = keyof typeof AIM_ANIMS

/** m_flFrameRate: frame units (of 256) per second. */
export const aimFrameRate = (a: AimAnim): number => (a.fps * 256) / (a.frames - 1)

export interface AimFrameState {
  /** pev->frame, 0 to 256 exclusive. */
  frame: number
  /** The aim sequence the frame belongs to; null before the first advance. */
  seq: AimAnimKey | null
  /** pev->animtime, seconds; 0 means never advanced. */
  animtime: number
}
export const newAimFrame = (): AimFrameState => ({ frame: 0, seq: null, animtime: 0 })

/** The animated aim sequence a ref_aim pose class plays, or null (static sequences: frame 0 for hit boxes). */
export const animKeyOfPose = (pose: string | undefined): AimAnimKey | null =>
  pose === 'knife' ? 'knife' : pose === 'dualpistols' ? 'elite' : null

/** One StudioFrameAdvance at game time `time` (seconds) for aim sequence `seq` (a looping sequence). */
export function advanceAimFrame(s: AimFrameState, seq: AimAnimKey, time: number): void {
  // SetAnimation: a different aim sequence restarts the animation at frame 0.
  if (s.seq !== seq) {
    s.seq = seq
    s.frame = 0
  }
  let dt = time - s.animtime
  if (dt <= 0.001 || s.animtime === 0) dt = 0
  s.animtime = time
  s.frame += dt * aimFrameRate(AIM_ANIMS[seq])
  s.frame -= Math.trunc(s.frame / 256) * 256
}

/** Hit box sampling position in the sequence: floor and ceil frame indices and the lerp fraction. */
export function aimSampleAt(frame: number, a: AimAnim): { i0: number; i1: number; frac: number } {
  const f = (frame * (a.frames - 1)) / 256
  const i0 = Math.floor(f)
  return { i0, i1: i0 + 1, frac: f - i0 }
}

/**
 * The seam the knife/elite grids will plug into: given per-frame aim cells, the pose consumer asks for the (i0, i1, frac)
 * sample of the current phase. No grid is wired yet, so nothing calls this and hit boxes still use frame 0.
 */
export type AimFrameSampler = (s: AimFrameState) => { i0: number; i1: number; frac: number } | null
export const aimFrameSampler: AimFrameSampler = (s) =>
  s.seq === null ? null : aimSampleAt(s.frame, AIM_ANIMS[s.seq])

/**
 * PostThink's StudioFrameAdvance for a player whose aim class is `pose` at game time `time`. A static class has no
 * animated frame: the frame is 0 (so a later switch to knife/elite starts from frame 0) and animtime is
 * still stamped, as StudioFrameAdvance does every frame.
 */
export function stepAimFrame(s: AimFrameState, pose: string | undefined, time: number): void {
  const key = animKeyOfPose(pose)
  if (key) advanceAimFrame(s, key, time)
  else {
    s.frame = 0
    s.animtime = time
  }
}
