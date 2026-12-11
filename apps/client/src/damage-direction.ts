// Row 1.41: the pain compass. The server's hit event carries the attacker origin (feet); this
// module turns it into screen-relative angles and a fading stack. The angle math is pure and
// pinned by unit tests; main.ts owns the DOM pool and the per-frame render.
//
// Convention: angleDeg is CSS-clockwise (0 = attacker dead ahead, +90 = screen right,
// -90 = screen left, 180 = behind). viewYaw uses the sim convention: degrees, forward =
// [cos(yaw), sin(yaw)], so an attacker bearing viewYaw + 90 is on the player's screen LEFT,
// and negating the difference gives the CSS rotation directly.

/** How long a direction stays on screen [U: recorded interpretation, do not call it verified]. */
export const PAIN_FADE_MS = 1500

/** Most directions kept on screen; newer hits push the oldest out. */
export const PAIN_POOL = 8

/** Hits closer than this to an active entry refresh it instead of stacking another arc. */
const MERGE_DEG = 5

/** Shared empty result: the per-frame render must not allocate while nothing is showing. */
const NONE: PainEntry[] = []

export interface PainEntry {
  /** CSS-clockwise degrees: 0 ahead, +90 right, -90 left, 180 behind. */
  angleDeg: number
  /** 1 fresh, 0 faded out. */
  opacity: number
}

interface Hit {
  /** World bearing from the victim to the attacker, sim degrees. */
  bearing: number
  at: number
  /** Server tick the hit arrived on; undefined for events from servers that send no tick. */
  tick?: number
}

/** Normalize to (-180, 180] so an attacker dead behind reads 180, not -180. */
function normDeg(d: number): number {
  let a = ((d % 360) + 360) % 360
  if (a > 180) a -= 360
  if (a === -180) a = 180
  return a
}

export class PainCompass {
  private hits: Hit[] = []

  /**
   * Record a hit: attacker at (fromX, fromY), victim at (myX, myY), at time nowMs.
   * tick is the OCCURRENCE tick: the sim step that produced the hit (the hit event's `et`,
   * stamped at the room's enqueue boundary; the snap tick batches up to SNAP_EVERY steps and is
   * NOT the occurrence tick). Row 1.41: the source emits ONE Damage message per frame carrying
   * the LAST inflictor's Center (dmg_inflictor is overwritten per hit, basemonster.cpp:436-439;
   * player.cpp:7785-7824), while the wire carries one hit event per hit (per-hit origins, health
   * sums identical - packages/sim/test/damage-direction-message.test.ts). So a hit on the same
   * occurrence tick as ANY live entry REPLACES that entry instead of stacking a second arc: one
   * tick, one arc, last origin. Hits on different ticks stack as before. Events without an
   * occurrence tick never collapse (old servers).
   */
  addHit(
    nowMs: number,
    fromX: number,
    fromY: number,
    myX: number,
    myY: number,
    tick?: number,
  ): void {
    const bearing = (Math.atan2(fromY - myY, fromX - myX) * 180) / Math.PI
    const same = tick === undefined ? undefined : this.hits.find((h) => h.tick === tick)
    if (same) {
      same.bearing = bearing
      same.at = nowMs
      return
    }
    const near = this.hits.find((h) => Math.abs(normDeg(h.bearing - bearing)) < MERGE_DEG)
    if (near) {
      near.bearing = bearing
      near.at = nowMs
      near.tick = tick
      return
    }
    this.hits.push({ bearing, at: nowMs, tick })
    if (this.hits.length > PAIN_POOL) this.hits = this.hits.slice(-PAIN_POOL)
  }

  /** Clear on death/respawn so stale arrows never greet a new life. */
  clear(): void {
    this.hits = []
  }

  /** Entries visible this frame, oldest first. Drops expired entries. */
  active(nowMs: number, viewYaw: number): PainEntry[] {
    this.hits = this.hits.filter((h) => nowMs - h.at < PAIN_FADE_MS)
    if (this.hits.length === 0) return NONE
    return this.hits.map((h) => ({
      angleDeg: normDeg(-(h.bearing - viewYaw)),
      opacity: 1 - (nowMs - h.at) / PAIN_FADE_MS,
    }))
  }
}

/**
 * Victim-side filter: only a hit on me from someone else shows a direction. Fall damage emits a
 * separate 'fall' event with no origin, so it can never show one (row 1.41); self damage shows none.
 */
export function showsPainDirection(
  e: { t: string; id?: number; target?: number; from?: [number, number, number] },
  myId: number,
): boolean {
  // No origin, no direction: old servers (and non-victim seats) send the hit without `from`.
  return e.t === 'hit' && e.target === myId && e.id !== myId && e.from !== undefined
}
