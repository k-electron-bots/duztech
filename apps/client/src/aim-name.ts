// Row 1.138: the name under the crosshair. Source: CBasePlayer::UpdateStatusBar (server side): a
// trace from the eye along the view angles (plus punch) for MAX_ID_RANGE 2048 units against real
// entities; a player hit is named. mp_playerid default 0 (everyone) names teammates AND enemies;
// 1 names teammates only, 2 names nobody. Hitbox simplification: the movement hull box (x,y +-16,
// z +-36 standing or +-18 ducked), only the world occludes. Not ported: the 2 s hold after leaving
// the target is ported by AimTracker below; not ported: flash-blind hiding, smoke blocking, the
// spectator range 8192, the mp_playerid / showhealth / field cvars (defaults 0 / 1 / 3 assumed).
import type { Vec3 } from '@duztech/sim'

export interface AimPlayer {
  id: number
  name: string
  team: 'T' | 'CT'
  pos: Vec3
  ducked: boolean
  alive: boolean
  /** Current health out of 100 (max_health 100); defaults to 100 when absent. */
  health?: number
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

export interface Aimed {
  name: string
  mate: boolean
  /** Health percent, only for teammates (mp_playerid_showhealth default 1), truncated like the server. */
  health?: number
}

/** The nearest living other player the view ray enters within range, named or not. */
function nearestEntity(q: AimQuery): { p: AimPlayer; t: number } | null {
  const wall = q.worldDist(q.eye, q.dir)
  let best: { p: AimPlayer; t: number } | null = null
  for (const p of q.players) {
    if (!p.alive || p.id === q.myId) continue
    const hz = p.ducked ? HALF_Z_DUCK : HALF_Z_STAND
    const lo: Vec3 = [p.pos[0] - HALF_XY, p.pos[1] - HALF_XY, p.pos[2] - hz]
    const hi: Vec3 = [p.pos[0] + HALF_XY, p.pos[1] + HALF_XY, p.pos[2] + hz]
    const t = rayBox(q.eye, q.dir, lo, hi)
    if (t === null || t >= wall || t > MAX_ID_RANGE) continue
    if (!best || t < best.t) best = { p, t }
  }
  return best
}

function aimedOf(q: AimQuery, hit: AimPlayer): Aimed | null {
  const mode = q.mode ?? 'everyone'
  const mate = hit.team === q.myTeam
  if (mode === 'off' || (mode === 'teamonly' && !mate)) return null
  const out: Aimed = { name: hit.name, mate }
  if (mate) out.health = Math.trunc(Math.fround(Math.fround((hit.health ?? 100) / 100) * 100)) // float32 like int((health / max_health) * 100)
  return out
}

/**
 * What to draw, or null: the nearest living player on the view ray within range that no wall
 * hides. The ray stops at the first entity, so an enemy in front hides a teammate behind it even
 * when enemies are not named (mp_playerid 1).
 */
export function playerAtCrosshair(q: AimQuery): Aimed | null {
  const hit = nearestEntity(q)
  return hit ? aimedOf(q, hit.p) : null
}

// Known difference: the server runs UpdateStatusBar every 0.2 s, so the real hold ends 2.0 to 2.2 s
// after the last sighting and a new target shows up to 0.2 s late; this runs per frame.
export const AIM_HOLD_MS = 2000

/**
 * UpdateStatusBar's hold: when the trace hits nothing at all (open air for the full range) the
 * last target stays for 2 s (m_flStatusBarDisappearDelay). A wall in range or any other entity
 * hit ends it at once.
 */
export class AimTracker {
  private last: Aimed | null = null
  private until = Number.NEGATIVE_INFINITY

  update(nowMs: number, q: AimQuery): Aimed | null {
    const hit = nearestEntity(q)
    if (hit) {
      const a = aimedOf(q, hit.p)
      this.last = a
      this.until = a ? nowMs + AIM_HOLD_MS : Number.NEGATIVE_INFINITY
      return a
    }
    const open = q.worldDist(q.eye, q.dir) >= MAX_ID_RANGE
    if (open && this.last && nowMs < this.until) return this.last
    this.last = null
    return null
  }
}
