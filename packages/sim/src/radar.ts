import type { Vec3 } from './vec'

// Row 1.92, spec docs/specs/007-radar.md. [R] player.cpp CBasePlayer::UpdateClientData radar block (about 7914-7955), called from PreThink (4831).
// A living player's radar block fires when time > next (strictly), then next = time + 1.0 s.
// At spawn next = time and lastOrigin = (0,0,0). On a fire a message is sent only if the origin
// is >= 64 u (3D) from lastOrigin; lastOrigin is set on every fire, sent or not.

/** Strict `>` on integer ticks: next fire is 1.0 s (100 ticks) plus one tick after the last. [U]: the 101-tick period is unmeasured (the reference float clock may give 100). */
export const RADAR_PERIOD_TICKS = 101
export const RADAR_TOLERANCE = 64

export interface RadarState {
  /** Fires on the first tick strictly greater than this. */
  nextTick: number
  lastOrigin: Vec3
}

export const newRadarState = (spawnTick: number): RadarState => ({
  nextTick: spawnTick,
  lastOrigin: [0, 0, 0],
})

/** One tick of the radar block for a living player; the origin to broadcast, or null. */
export function radarStep(s: RadarState, tick: number, pos: Vec3): Vec3 | null {
  if (tick <= s.nextTick) return null
  s.nextTick = tick + RADAR_PERIOD_TICKS - 1
  const moved = Math.hypot(
    pos[0] - s.lastOrigin[0],
    pos[1] - s.lastOrigin[1],
    pos[2] - s.lastOrigin[2],
  )
  s.lastOrigin = [pos[0], pos[1], pos[2]]
  return moved >= RADAR_TOLERANCE ? [pos[0], pos[1], pos[2]] : null
}
