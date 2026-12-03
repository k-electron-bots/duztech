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
    this.hits.push({
      bearing: (Math.atan2(fromY - myY, fromX - myX) * 180) / Math.PI,
      at: nowMs,
    })
  }

  /** Clear on death/respawn so stale arrows never greet a new life. */
  clear(): void {
    this.hits = []
  }

  /** Entries visible this frame, oldest first. Drops expired entries. */
  active(nowMs: number, viewYaw: number): PainEntry[] {
    this.hits = this.hits.filter((h) => nowMs - h.at < PAIN_FADE_MS)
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
  e: { t: string; id?: number; target?: number },
  myId: number,
): boolean {
  return e.t === 'hit' && e.target === myId && e.id !== myId
}
