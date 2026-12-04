// Teammate radar (row 1.92), spec docs/specs/007-radar.md.
// [R] mapping from the open-source reimplementation of the reference client HUD (WorldToRadar, Draw):
// radar x = r sin(off), y = -r cos(off), off = viewYaw - atan2(diff), r = min(dist / 32, maxRadius),
// z = self.z - obj.z; marker by z with a 128 u threshold. Positions are the last radar message per
// teammate (the server sends at most once a second, only after 64 u of movement), not the snapshot.
// [U] radar size, look and glyph drawing are our own; the reference sprite is closed client art.

export type Vec3 = [number, number, number]

/** [R] world units per radar pixel. */
export const RADAR_SCALE = 32
/** [R] z difference (units) at which the dot becomes a T glyph. */
export const RADAR_Z_DIFF = 128
/** [U] radar square size in px; the reference sprite size is closed-client data. */
export const RADAR_SIZE = 128
export const RADAR_MAX_RADIUS = RADAR_SIZE / 2

const DEG = Math.PI / 180

export interface RadarPoint {
  x: number
  y: number
  z: number
}

/** Radar-space offset of obj from self for a view yaw in degrees (y grows down: ahead is up). */
export function worldToRadar(
  self: Vec3,
  obj: Vec3,
  viewYawDeg: number,
  maxRadius = RADAR_MAX_RADIUS,
): RadarPoint {
  let dx = obj[0] - self[0]
  let dy = obj[1] - self[1]
  if (dx === 0) dx = 0.00001
  if (dy === 0) dy = 0.00001
  const off = viewYawDeg * DEG - Math.atan2(dy, dx)
  const r = Math.min(Math.hypot(dx, dy) / RADAR_SCALE, maxRadius)
  return { x: r * Math.sin(off), y: -r * Math.cos(off), z: self[2] - obj[2] }
}

export type MarkerKind = 'dot' | 'above' | 'below'

/** z is self minus object: <= -128 the teammate is higher (T), >= 128 lower (flipped T). */
export function markerKind(z: number): MarkerKind {
  if (z > -RADAR_Z_DIFF && z < RADAR_Z_DIFF) return 'dot'
  return z <= -RADAR_Z_DIFF ? 'above' : 'below'
}

export interface RadarMarker extends RadarPoint {
  id: number
  kind: MarkerKind
}

export interface RadarEvent {
  t: 'radar'
  id: number
  team: 'T' | 'CT'
  pos: Vec3
}

/** The radar is shown only to a living local player (not dead, not spectating). [R] */
export const radarVisible = (me: { alive: boolean } | undefined): boolean => !!me && me.alive

export class RadarTracker {
  private last = new Map<number, Vec3>()

  onEvent(e: RadarEvent): void {
    this.last.set(e.id, [e.pos[0], e.pos[1], e.pos[2]])
  }

  reset(): void {
    this.last.clear()
  }

  /** Markers for living teammates other than me, from their last radar origin. None when I am dead. */
  markers(
    me: { id: number; team: 'T' | 'CT'; alive: boolean; pos: Vec3 },
    viewYawDeg: number,
    players: { id: number; team: 'T' | 'CT'; alive: boolean }[],
  ): RadarMarker[] {
    if (!me.alive) return []
    const out: RadarMarker[] = []
    for (const p of players) {
      if (p.id === me.id || !p.alive || p.team !== me.team) continue
      const at = this.last.get(p.id)
      if (!at) continue
      const r = worldToRadar(me.pos, at, viewYawDeg)
      out.push({ id: p.id, kind: markerKind(r.z), ...r })
    }
    return out
  }
}

/** [U] Draws the radar: dark green square, faint cross lines, a center triangle for me, white teammate marks. */
export function drawRadar(ctx: CanvasRenderingContext2D, markers: RadarMarker[]): void {
  const s = RADAR_SIZE
  const c = s / 2
  ctx.clearRect(0, 0, s, s)
  ctx.fillStyle = 'rgba(20, 60, 20, 0.55)'
  ctx.fillRect(0, 0, s, s)
  ctx.strokeStyle = 'rgba(120, 200, 120, 0.9)'
  ctx.lineWidth = 1
  ctx.strokeRect(0.5, 0.5, s - 1, s - 1)
  ctx.strokeStyle = 'rgba(120, 200, 120, 0.25)'
  ctx.beginPath()
  ctx.moveTo(c, 0)
  ctx.lineTo(c, s)
  ctx.moveTo(0, c)
  ctx.lineTo(s, c)
  ctx.stroke()
  ctx.fillStyle = 'rgba(180, 255, 180, 0.9)'
  ctx.beginPath()
  ctx.moveTo(c, c - 4)
  ctx.lineTo(c - 3, c + 3)
  ctx.lineTo(c + 3, c + 3)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#fff'
  for (const m of markers) {
    const x = Math.round(c + m.x)
    const y = Math.round(c + m.y)
    if (m.kind === 'dot') ctx.fillRect(x - 2, y - 2, 4, 4)
    else if (m.kind === 'above') {
      ctx.fillRect(x - 4, y - 4, 8, 2) // T: bar on top, stem down
      ctx.fillRect(x - 1, y - 2, 2, 5)
    } else {
      ctx.fillRect(x - 1, y - 3, 2, 5) // flipped T: stem up, bar below
      ctx.fillRect(x - 4, y + 2, 8, 2)
    }
  }
}
