// Row 1.51 (pm_shared.cpp PM_UpdateStepSound): footstep timer and rules. Pure module: Game feeds
// measured state (speed, water points, surface) and emits the returned step as an event. The
// per-surface samples stay placeholders [U]; the rules are [R].

export type StepSurface =
  | 'concrete'
  | 'metal'
  | 'grate'
  | 'tile'
  | 'slosh'
  | 'dirt'
  | 'vent'
  | 'water'

export interface StepState {
  /** ms until the next allowed step; counts down with frame time. */
  timer: number
}

export const newStepState = (): StepState => ({ timer: 0 })

export interface FootstepInput {
  dtMs: number
  /** Full 3D velocity length. */
  speed: number
  onGround: boolean
  onLadder: boolean
  ducked: boolean
  /** ms left in the ground duck transition (engine flDuckTime). */
  duckTime: number
  /** Reference knee point: origin (hull centre) z - 0.3 x hull height is in water. Probed lazily,
   * only when a step can play (the probe is a BSP contents query). */
  kneeWater: () => boolean
  /** Reference feet point: origin z - 0.5 x hull height is in water. */
  feetWater: boolean
  frozen: boolean
  /** Surface class under the player; default concrete. Probed lazily, only for a played step
   * that is not a ladder or water step. */
  surface: () => StepSurface
}

export interface Step {
  volume: number
  surface: StepSurface
}

/** Concrete/metal/grate/tile/slosh 0.5, dirt 0.55, vent 0.7 [R]. */
const SURFACE_VOLUME: Record<string, number> = {
  concrete: 0.5,
  metal: 0.5,
  grate: 0.5,
  tile: 0.5,
  slosh: 0.5,
  dirt: 0.55,
  vent: 0.7,
}

/**
 * PM_CheckFalling (pm_shared.cpp:2907-2936): the landing scrape. The gate is fv >= 296 (rig, row
 * 1.77: the source's PM_PLAYER_FALL_PUNCH_THRESHHOLD 250 does not reproduce on the binary). The
 * volume follows the fall velocity: over PM_PLAYER_MAX_SAFE_FALL_SPEED 580 -> 1.0, over 290 ->
 * 0.85, in water always 0.5. The source's fv < 350 -> 0 tier sits below the 296 gate and is
 * unreachable. The scrape plays during the move, so a fatal landing still scrapes, a live
 * walk-step timer does not block it, and the walk timer resets to 300 (game.ts applies both).
 */
export const FALL_SCRAPE_GATE = 296
export function landingVolume(fallVelocity: number, inWater: boolean): number | null {
  if (fallVelocity < FALL_SCRAPE_GATE) return null
  if (inWater) return 0.5
  if (fallVelocity > 580) return 1.0
  return 0.85
}

/** PM_UnDuck (pm_shared.cpp:2089-2093): a successful unduck drains 100 ms, floored at 0. */
export function unduckDrain(s: StepState): void {
  s.timer = Math.max(0, s.timer - 100)
}

/** PM_ReduceTimers: the step timer counts down with frame time, frozen or not. */
export function stepCountdown(s: StepState, dtMs: number): void {
  if (s.timer > 0) s.timer = Math.max(0, s.timer - dtMs)
}

export function stepTick(s: StepState, i: FootstepInput): Step | null {
  // Source order: PM_ReduceTimers counts the timer down unconditionally; PM_UpdateStepSound then
  // gates on the timer, on FL_FROZEN, and only then applies the speed rule. A frozen or slow tick
  // therefore still drains the timer; the slow park fires only once it has fully drained.
  stepCountdown(s, i.dtMs)
  if (s.timer > 0) return null
  if (i.frozen) return null
  // Walking is 130 u/s, so walking is silent: a slow tick with a drained timer parks it at 400.
  if (i.speed <= 150) {
    s.timer = 400
    return null
  }
  if (!i.onGround && !i.onLadder) return null
  let volume: number
  let interval: number
  let surface: StepSurface
  if (i.onLadder) {
    volume = 0.35
    interval = 350
    surface = i.surface() // ladder steps keep the under-foot class; the client maps the sample
  } else if (i.kneeWater()) {
    volume = 0.65
    interval = 600
    surface = 'water'
  } else if (i.feetWater) {
    volume = 0.5
    interval = 300
    surface = 'water'
  } else {
    surface = i.surface()
    volume = SURFACE_VOLUME[surface] ?? 0.5
    interval = 300
  }
  if (i.ducked || i.onLadder) interval += 100
  if (i.ducked && i.duckTime < 950) volume *= 0.35
  s.timer = interval
  return { volume, surface }
}
