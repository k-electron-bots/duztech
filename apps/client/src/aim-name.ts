// Row 1.138: the name under the crosshair. Source: CBasePlayer::UpdateStatusBar (server side): a
// trace from the eye along the view angles (plus punch) for MAX_ID_RANGE 2048 units against real
// entities; a player hit is named. mp_playerid default 0 (everyone) names teammates AND enemies;
// 1 names teammates only, 2 names nobody. Hitbox simplification: the movement hull box (x,y +-16,
// z +-36 standing or +-18 ducked), only the world occludes. Not ported: the 2 s hold after leaving
// the target, flash-blind hiding, smoke blocking, the health % on teammates.
import type { Vec3 } from '@duztech/sim'

export interface AimPlayer {
  id: number
  name: string
  team: 'T' | 'CT'
  pos: Vec3
  ducked: boolean
  alive: boolean
}

export type PlayerIdMode = 'everyone' | 'teamonly' | 'off'
export const MAX_ID_RANGE = 2048

export interface AimQuery {
  /** mp_playerid; the reference default is 0 = everyone. */
  mode?: PlayerIdMode
  eye: Vec3
  /** Unit view direction. */
  dir: Vec3
  myId: number
  myTeam: 'T' | 'CT'
  players: AimPlayer[]
  /** Distance along `dir` from `eye` to the first world surface (a huge number when clear). */
  worldDist: (eye: Vec3, dir: Vec3) => number
}

const HALF_XY = 16
const HALF_Z_STAND = 36
const HALF_Z_DUCK = 18

/** Ray vs axis-aligned box (slab method): the entry distance, or null on a miss. */
function rayBox(o: Vec3, d: Vec3, lo: Vec3, hi: Vec3): number | null {
  let tmin = 0
  let tmax = Number.POSITIVE_INFINITY
  for (let i = 0; i < 3; i++) {
    const oi = o[i] as number
    const di = d[i] as number
    const l = lo[i] as number
    const h = hi[i] as number
    if (Math.abs(di) < 1e-9) {
      if (oi < l || oi > h) return null
      continue
    }
    let t1 = (l - oi) / di
    let t2 = (h - oi) / di
    if (t1 > t2) [t1, t2] = [t2, t1]
    tmin = Math.max(tmin, t1)
    tmax = Math.min(tmax, t2)
    if (tmin > tmax) return null
  }
  return tmin
}

/** The name to draw, or null: the nearest living player on the view ray within range that no wall hides. */
export function playerAtCrosshair(q: AimQuery): { name: string; mate: boolean } | null {
  const mode = q.mode ?? 'everyone'
  if (mode === 'off') return null
  const wall = q.worldDist(q.eye, q.dir)
  let best: { t: number; name: string; mate: boolean } | null = null
  for (const p of q.players) {
    const mate = p.team === q.myTeam
    if (!p.alive || p.id === q.myId || (mode === 'teamonly' && !mate)) continue
    const hz = p.ducked ? HALF_Z_DUCK : HALF_Z_STAND
    const lo: Vec3 = [p.pos[0] - HALF_XY, p.pos[1] - HALF_XY, p.pos[2] - hz]
    const hi: Vec3 = [p.pos[0] + HALF_XY, p.pos[1] + HALF_XY, p.pos[2] + hz]
    const t = rayBox(q.eye, q.dir, lo, hi)
    if (t === null || t >= wall || t > MAX_ID_RANGE) continue
    if (!best || t < best.t) best = { t, name: p.name, mate }
  }
  return best ? { name: best.name, mate: best.mate } : null
}
