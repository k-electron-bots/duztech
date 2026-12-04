// Row 1.138 [U]: teammate name under the crosshair. The reference HUD names a teammate you aim at
// and shows no enemy names in the default mode (closed client: range and fade are not known, so
// there is no distance limit here beyond the first world wall). The hit volume is the player's
// movement hull box (x,y +-16, z +-36 standing or +-18 ducked around the origin).
import type { Vec3 } from '@duztech/sim'

export interface AimPlayer {
  id: number
  name: string
  team: 'T' | 'CT'
  pos: Vec3
  ducked: boolean
  alive: boolean
}

export interface AimQuery {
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

/** The name to draw, or null: the nearest living teammate on the view ray that no wall hides. */
export function teammateAtCrosshair(q: AimQuery): string | null {
  const wall = q.worldDist(q.eye, q.dir)
  let best: { t: number; name: string } | null = null
  for (const p of q.players) {
    if (!p.alive || p.id === q.myId || p.team !== q.myTeam) continue
    const hz = p.ducked ? HALF_Z_DUCK : HALF_Z_STAND
    const lo: Vec3 = [p.pos[0] - HALF_XY, p.pos[1] - HALF_XY, p.pos[2] - hz]
    const hi: Vec3 = [p.pos[0] + HALF_XY, p.pos[1] + HALF_XY, p.pos[2] + hz]
    const t = rayBox(q.eye, q.dir, lo, hi)
    if (t === null || t >= wall) continue
    if (!best || t < best.t) best = { t, name: p.name }
  }
  return best ? best.name : null
}
