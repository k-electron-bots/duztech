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
  /** Reference knee point: origin (hull centre) z - 0.3 x hull height is in water. */
  kneeWater: boolean
  /** Reference feet point: origin z - 0.5 x hull height is in water. */
  feetWater: boolean
  frozen: boolean
  /** Surface class under the player; default concrete. */
  surface: StepSurface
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

export function stepTick(s: StepState, i: FootstepInput): Step | null {
  if (i.frozen) return null
  // Walking is 130 u/s, so walking is silent; the timer parks at 400 every slow tick, so a player
  // who speeds back up waits out the parked remainder before the next step (reference order).
  if (i.speed <= 150) {
    s.timer = 400
    return null
  }
  if (s.timer > 0) s.timer -= i.dtMs
  if (s.timer > 0) return null
  if (!i.onGround && !i.onLadder) return null
  let volume: number
  let interval: number
  let surface = i.surface
  if (i.onLadder) {
    volume = 0.35
    interval = 350
  } else if (i.kneeWater) {
    volume = 0.65
    interval = 600
    surface = 'water'
  } else if (i.feetWater) {
    volume = 0.5
    interval = 300
    surface = 'water'
  } else {
    volume = SURFACE_VOLUME[surface] ?? 0.5
    interval = 300
  }
  if (i.ducked || i.onLadder) interval += 100
  if (i.ducked && i.duckTime < 950) volume *= 0.35
  s.timer = interval
  return { volume, surface }
}
