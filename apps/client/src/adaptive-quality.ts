/**
 * Adaptive quality: one controller that watches live frame intervals and steps render
 * resolution and the MSAA tier up or down to hold 60 fps, always walking back toward
 * full quality when headroom returns (Karim, 2026-12-11: "make these things dynamically
 * adjusted based on live game performance").
 *
 * Presentation only: this module never touches sim, network or input. It only decides a
 * quality level; QualityPipeline applies it to the render target. HUD, crosshair and
 * radar are DOM layers and never scale.
 */

export interface QualityLevel {
  /** Fraction of native backing resolution the 3D scene is shaded at. */
  scale: number
  msaa: 2 | 4
}

/**
 * The ladder, from full quality (level 0) to the floor. Stepping down drops MSAA 4x to
 * 2x first (the cheapest visible change), then render scale; recovery climbs back one
 * level at a time, restoring scale before MSAA so full MSAA returns last. 100% is the
 * ceiling, 50% the floor: the system never goes below half-res and never settles at a
 * fixed downscale - it holds a level only while frames need it.
 */
export const QUALITY_LEVELS: readonly QualityLevel[] = [
  { scale: 1, msaa: 4 },
  { scale: 1, msaa: 2 },
  { scale: 0.9, msaa: 2 },
  { scale: 0.8, msaa: 2 },
  { scale: 0.7, msaa: 2 },
  { scale: 0.6, msaa: 2 },
  { scale: 0.5, msaa: 2 },
]

export const ADAPTIVE_TUNING = {
  /** Frame budget the controller aims to hold (60 fps). */
  budgetMs: 16.9,
  /** Rolling average above this counts as over budget. */
  downMs: 18.5,
  /** Rolling average below this counts as headroom; the gap to downMs is the hysteresis
   * band that stops borderline machines from oscillating. Must be above 16.7 so a locked
   * 60 Hz vsync feed always counts as headroom and quality can recover. */
  upMs: 17.2,
  /** Sustained over-budget time before stepping down one level. */
  downDwellMs: 600,
  /** Sustained headroom before stepping back up; deliberately much longer than the
   * down dwell so quality drops fast but recovers slowly. */
  upDwellMs: 3000,
  /** After any level change: keep sampling, but make no decisions while the new level
   * settles (framebuffer reallocation and shader warm-up hitch the next frames). */
  settleMs: 1200,
  /** Frames in the rolling average: long enough to absorb one-off hitches, short
   * enough to react to real fights. */
  window: 24,
  /** Minimum evidence before any decision: the first frames after a menu, spawn or
   * pointer-lock gap say nothing about steady-state load. */
  minSamples: 8,
} as const

/**
 * QA pin: ?quality=off pins full quality (level 0), ?quality=N pins level N, both with
 * adaptation disabled so capture harnesses are deterministic. Absent or invalid values
 * leave the adaptive controller on.
 */
export function pinnedQualityLevel(search: string): number | undefined {
  const q = new URLSearchParams(search).get('quality')
  if (q === null) return undefined
  if (q === 'off') return 0
  const n = Number(q)
  if (!Number.isFinite(n)) return undefined
  return Math.max(0, Math.min(QUALITY_LEVELS.length - 1, Math.trunc(n)))
}

export function qualityLabel(level: number): string {
  const q = QUALITY_LEVELS[level]
  return `${Math.round(q.scale * 100)}% scale, MSAA ${q.msaa}x (level ${level}/${QUALITY_LEVELS.length - 1})`
}

export class AdaptiveQuality {
  /** Index into QUALITY_LEVELS; 0 is full quality. */
  level = 0
  /** Level changes since construction, surfaced in the perf-meter summary. */
  changes = 0
  private ring: number[] = []
  private prev: number | undefined
  private overSince: number | undefined
  private underSince: number | undefined
  private settleUntil = 0

  /**
   * Feed one animation-frame timestamp. Inactive frames (menus, death cam without lock,
   * hidden tab) carry no load evidence: they reset the measurement without changing the
   * level, so a gap never triggers a step and the chosen level persists.
   */
  record(now: number, active: boolean): void {
    if (!active) {
      this.prev = undefined
      this.ring.length = 0
      this.overSince = undefined
      this.underSince = undefined
      return
    }
    const before = this.prev
    this.prev = now
    if (before === undefined || now <= before) return
    this.ring.push(now - before)
    if (this.ring.length > ADAPTIVE_TUNING.window) this.ring.shift()
    if (now < this.settleUntil || this.ring.length < ADAPTIVE_TUNING.minSamples) return
    const avg = this.ring.reduce((sum, ms) => sum + ms, 0) / this.ring.length

    if (avg > ADAPTIVE_TUNING.downMs) {
      this.overSince ??= now
      if (now - this.overSince >= ADAPTIVE_TUNING.downDwellMs) this.stepTo(this.level + 1, now)
    } else {
      this.overSince = undefined
    }
    if (avg < ADAPTIVE_TUNING.upMs) {
      this.underSince ??= now
      if (now - this.underSince >= ADAPTIVE_TUNING.upDwellMs) this.stepTo(this.level - 1, now)
    } else {
      this.underSince = undefined
    }
  }

  private stepTo(level: number, now: number): void {
    const clamped = Math.max(0, Math.min(QUALITY_LEVELS.length - 1, level))
    if (clamped !== this.level) {
      this.level = clamped
      this.changes++
    }
    // Always re-arm the settle window, even at the ladder ends: a refused step still
    // means the machine is far from budget and re-evaluating every frame is wasted work.
    this.settleUntil = now + ADAPTIVE_TUNING.settleMs
    this.overSince = undefined
    this.underSince = undefined
  }

  get current(): QualityLevel {
    return QUALITY_LEVELS[this.level]
  }

  get label(): string {
    return qualityLabel(this.level)
  }
}
