import { TICK_RATE } from './constants'
import type { Rng } from './rng'
import type { Vec3 } from './vec'

/**
 * Bot aim error, ported from CCSBot::SetAimOffset / UpdateAimOffset (cs_bot_weapon.cpp:179-234) and the acquire step
 * (cs_bot_statemachine.cpp:350-367). [R] structure and numbers; the smoothing is the source's 0.1 per Upkeep call
 * (the caller runs aimUpdate only on Upkeep frames, botcadence.ts).
 * The offset is added to the aim spot in world units on all three axes (cs_bot_update.cpp:112-114).
 */
export interface AimMem {
  off: Vec3
  goal: Vec3
  /** Tick the goal is re-rolled. */
  next: number
  /** Tick the view last moved fast: accuracy "focuses in" while the view stays still. */
  spread: number
  lastYaw: number
}

export const newAim = (): AimMem => ({
  off: [0, 0, 0],
  goal: [0, 0, 0],
  next: 0,
  spread: 0,
  lastYaw: 0,
})

/** UpdateAimOffset eases 0.1 of the way per call (cs_bot_weapon.cpp:224-231). It is Upkeep content, so the call rate is the Upkeep rate. */
const STIFFNESS = 0.1
/** IsViewMoving(100): the view turned faster than 100 deg/s; measured per Upkeep call (1/30 s) it is 100/30 deg. */
const VIEW_MOVING_DEG_PER_CALL = 100 / 30

function setOffset(a: AimMem, rng: Rng, tick: number, accuracy: number, range: number): void {
  let acc = accuracy
  if (acc < 1) {
    // focus time: 2 to 5 s to settle, helping at most up to 0.75
    const focusTime = Math.max(5 * (1 - acc), 2)
    const focus = Math.min(0.75, (tick - a.spread) / TICK_RATE / focusTime)
    acc = Math.max(acc, focus)
  }
  const err = range * 0.1 * (1 - acc) // fov / default fov is 1: bots do not scope in the sim
  a.goal = [rng.range(-err, err), rng.range(-err, err), rng.range(-err, err)]
  a.next = tick + Math.round(rng.range(0.25, 1) * TICK_RATE)
}

/** First sight of an enemy: aim at it at once, with accuracy halved for a 180 degree turn. */
export function aimAcquire(
  a: AimMem,
  rng: Rng,
  tick: number,
  skill: number,
  deltaYaw: number,
  range: number,
): void {
  const turn = Math.min(180, Math.abs(deltaYaw)) / 180
  a.spread = tick
  const acc = skill / (1 + turn)
  setOffset(a, rng, tick, acc, range)
  a.next = tick + Math.round(rng.range(0.25 + turn, 1.5) * TICK_RATE)
}

/** Every Upkeep frame with an enemy in view: re-roll the goal when due, then ease the offset toward it. */
export function aimUpdate(
  a: AimMem,
  rng: Rng,
  tick: number,
  skill: number,
  range: number,
  yaw: number,
): void {
  let dy = yaw - a.lastYaw
  while (dy > 180) dy -= 360
  while (dy < -180) dy += 360
  a.lastYaw = yaw
  if (Math.abs(dy) > VIEW_MOVING_DEG_PER_CALL) a.spread = tick
  if (tick >= a.next) setOffset(a, rng, tick, skill, range)
  for (let i = 0; i < 3; i++)
    a.off[i] = (a.off[i] as number) + STIFFNESS * ((a.goal[i] as number) - (a.off[i] as number))
}
