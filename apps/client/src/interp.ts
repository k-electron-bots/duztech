// Entity interpolation on the server tick timeline (spec 009 S1, ledger rows 1.72/1.73).
// [U] Past the newest snapshot the client extrapolates linearly for at most 25 ticks (0.25 s) then holds.
// The 0.25 s cap is the Source cl_extrapolate_amount default; the reference engine's client is closed code, so it is unverified.
export const EXTRAPOLATE_TICKS = 25
const TELEPORT_UNITS = 300

export interface InterpPlayer {
  id: number
  pos: number[]
  yaw: number
}
export interface InterpSnap<P extends InterpPlayer> {
  tick: number
  players: P[]
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** Yaw in degrees, short arc. */
export function lerpYaw(a: number, b: number, t: number): number {
  const d = ((((b - a) % 360) + 540) % 360) - 180
  return a + d * t
}

export const interpTeleport = (a: number[], b: number[]) =>
  Math.hypot((b[0] as number) - (a[0] as number), (b[1] as number) - (a[1] as number)) >
  TELEPORT_UNITS

export function sampleAt<P extends InterpPlayer>(
  snaps: InterpSnap<P>[],
  id: number,
  renderTick: number,
  firstIndex = 0,
  verticalVelocity?: (p: P) => number | undefined,
): { pos: number[]; yaw: number; s: P } | null {
  const n = snaps.length
  if (n <= firstIndex) return null
  const first = snaps[firstIndex] as InterpSnap<P>
  const last = snaps[n - 1] as InterpSnap<P>
  if (renderTick <= first.tick) {
    const p = first.players.find((q) => q.id === id)
    return p ? { pos: p.pos, yaw: p.yaw, s: p } : null
  }
  if (renderTick > last.tick) {
    const pb = last.players.find((q) => q.id === id)
    if (!pb) return null
    const prev = n - 2 >= firstIndex ? snaps[n - 2] : undefined
    const pa = prev?.players.find((q) => q.id === id)
    if (!prev || !pa || prev.tick === last.tick || interpTeleport(pa.pos, pb.pos))
      return { pos: pb.pos, yaw: pb.yaw, s: pb }
    const dt = Math.min(renderTick - last.tick, EXTRAPOLATE_TICKS)
    const span = last.tick - prev.tick
    const k = dt / span
    const vz = verticalVelocity?.(pb)
    return {
      pos: pb.pos.map((v, i) =>
        i === 2 && vz !== undefined && Number.isFinite(vz)
          ? v + vz * dt * 0.01
          : v + (v - (pa.pos[i] as number)) * k,
      ),
      yaw: pb.yaw,
      s: pb,
    }
  }
  for (let i = n - 1; i > firstIndex; i--) {
    const b = snaps[i] as InterpSnap<P>
    const a = snaps[i - 1] as InterpSnap<P>
    if (a.tick <= renderTick && renderTick <= b.tick) {
      const pb = b.players.find((q) => q.id === id)
      if (!pb) return null
      const pa = a.players.find((q) => q.id === id)
      if (!pa || interpTeleport(pa.pos, pb.pos)) return { pos: pb.pos, yaw: pb.yaw, s: pb }
      const t = (renderTick - a.tick) / (b.tick - a.tick || 1)
      return {
        pos: [
          lerp(pa.pos[0] as number, pb.pos[0] as number, t),
          lerp(pa.pos[1] as number, pb.pos[1] as number, t),
          lerp(pa.pos[2] as number, pb.pos[2] as number, t),
        ],
        yaw: lerpYaw(pa.yaw, pb.yaw, t),
        s: pb,
      }
    }
  }
  return null
}

// Keep the existing 5 ms correction budget, but spend it over one nominal 50 ms snapshot period.
const CLOCK_STEP_MS = 5
const CLOCK_SLEW_MS = 50

/** Maps local wall time to server ticks without stepping the presentation clock on packet arrival. */
export class TickClock {
  private offset = 0
  private correction = 0
  private anchorMs = 0
  private set = false

  private offsetAt(localMs: number): number {
    const fraction = Math.max(0, Math.min(1, (localMs - this.anchorMs) / CLOCK_SLEW_MS))
    return this.offset + fraction * this.correction
  }

  onSnap(tick: number, localMs: number): void {
    const sample = tick * 10 - localMs
    const offset = this.set ? this.offsetAt(localMs) : sample
    this.offset = offset
    this.correction = Math.max(-CLOCK_STEP_MS, Math.min(CLOCK_STEP_MS, sample - offset))
    this.anchorMs = localMs
    this.set = true
  }

  tickAt(localMs: number): number {
    return (localMs + this.offsetAt(localMs)) / 10
  }

  reset(): void {
    this.offset = 0
    this.correction = 0
    this.anchorMs = 0
    this.set = false
  }
}

/** Fractional server tick drawn at this wall time. Apply delay after sampling the wall clock. */
export function renderTickAt(clock: TickClock, nowMs: number, interpMs: number): number {
  return clock.tickAt(nowMs) - interpMs / 10
}

/** The tick a shot is judged against: the server tick of what is drawn, rounded down for the wire. */
export function viewTickAt(clock: TickClock, nowMs: number, interpMs: number): number {
  return Math.max(0, Math.floor(renderTickAt(clock, nowMs, interpMs)))
}
