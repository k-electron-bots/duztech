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

  /** Record a hit: attacker at (fromX, fromY), victim at (myX, myY), at time nowMs. */
  addHit(nowMs: number, fromX: number, fromY: number, myX: number, myY: number): void {
    const bearing = (Math.atan2(fromY - myY, fromX - myX) * 180) / Math.PI
    const near = this.hits.find((h) => Math.abs(normDeg(h.bearing - bearing)) < MERGE_DEG)
    if (near) {
      near.bearing = bearing
      near.at = nowMs
      return
    }
    this.hits.push({ bearing, at: nowMs })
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

/** Minimal wire-event shape the compass reads (protocol NetEvent is assignable to this). */
export interface CompassEvent {
  t: string
  id?: number
  target?: number
  from?: [number, number, number]
  /** Occurrence tick stamped by the room (the sim step that produced the hit); old servers omit it. */
  et?: number
}

/**
 * Victim-side filter: only a hit on me from someone else shows a direction. Fall damage emits a
 * separate 'fall' event with no origin, so it can never show one (row 1.41); self damage shows none.
 */
export function showsPainDirection(e: CompassEvent, myId: number): boolean {
  // No origin, no direction: old servers (and non-victim seats) send the hit without `from`.
  return e.t === 'hit' && e.target === myId && e.id !== myId && e.from !== undefined
}

/**
 * Row 1.41, the one-message-per-frame projection (source message semantics: dmg_take accumulates
 * per frame and dmg_inflictor keeps the LAST inflictor, basemonster.cpp:436-441, so the single
 * per-frame Damage message shows only the last attacker's origin, player.cpp:7785-7824). The wire
 * carries one hit event per hit, so the client preselects - BEFORE any compass mutation - the
 * indexes of the compass-eligible hits that may add an arc: the LAST eligible hit of each
 * occurrence tick (the hit event's et, stamped by the room from the producing sim step), plus
 * every eligible hit without an et (old servers: nothing collapses). Two-pass use: compute this
 * set, then process the snap's events in order as usual, skipping only the compass add for
 * preselected-out hits; flash, confirmations and death/spawn ordering stay per-event and intact.
 *
 * This is source message semantics, not independent proof of the original renderer's appearance.
 */
export function lastCompassHitIndexes(events: readonly CompassEvent[], myId: number): Set<number> {
  const lastByTick = new Map<number, number>()
  events.forEach((e, i) => {
    if (e.et !== undefined && showsPainDirection(e, myId)) lastByTick.set(e.et, i)
  })
  const keep = new Set<number>()
  events.forEach((e, i) => {
    if (!showsPainDirection(e, myId)) return
    if (e.et === undefined || lastByTick.get(e.et) === i) keep.add(i)
  })
  return keep
}
