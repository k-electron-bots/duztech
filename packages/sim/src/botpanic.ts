import { TICK_RATE } from './constants'
import type { Vec3 } from './vec'

/**
 * Bot panic when hurt by an enemy it cannot see: CCSBot::TakeDamage (cs_bot.cpp:100-165) and CCSBot::Panic
 * (cs_bot.cpp:443-500). [R] source-read. A panic turns the view to a spot and stuns the bot for a moment: it may not
 * fire until rand(0.1, 0.2) s after it acquired its enemy (cs_bot_weapon.cpp:51).
 */
/** IsSurprised: a panic lasts 5 s, and no second panic starts inside it. */
export const SURPRISE_TICKS = 5 * TICK_RATE
const NEVER = -1e9

export interface PanicMem {
  /** Tick of the last panic, NEVER when none (or cleared by the first shot after it). */
  surprisedAt: number
  /** The stun, in ticks: rand(0.1, 0.2) s. */
  delay: number
  /** The hit (Player.lastAttackedTick) this bot last looked at. */
  seenHit: number
}
export const newPanic = (): PanicMem => ({ surprisedAt: NEVER, delay: 0, seenHit: -1 })

export const isSurprised = (m: PanicMem, tick: number): boolean =>
  tick - m.surprisedAt < SURPRISE_TICKS
/** GetSurpriseDelay: the stun while surprised, else 0. */
export const surpriseDelayTicks = (m: PanicMem, tick: number): number =>
  isSurprised(m, tick) ? m.delay : 0
/** ClearSurpriseDelay: the first shot (or leaving the attack) ends the surprise. */
export const clearSurprise = (m: PanicMem): void => {
  m.delay = 0
  m.surprisedAt = NEVER
}

export interface PanicView {
  surprised: boolean
  /** The attacker or the hit time changed since the last hit this bot looked at. */
  isNewHit: boolean
  /** IsVisible(attacker, CHECK_FOV): in the view cone with a clear line. */
  attackerVisible: boolean
  attacking: boolean
  enemyVisible: boolean
  skill: number
}

export function shouldPanic(v: PanicView, rng: { range(lo: number, hi: number): number }): boolean {
  if (v.surprised || !v.isNewHit || v.attackerVisible) return false
  // Not attacking, or attacking without sight of the current enemy: panic to find the attacker.
  if (!v.attacking || !v.enemyVisible) return true
  const inv = 1 - v.skill
  return inv * inv * 50 > rng.range(0, 100)
}

/** The spot a panicking bot turns to. rng order: the shift (or side), then the height. */
export function panicSpot(
  origin: Vec3,
  yawDeg: number,
  enemy: Vec3,
  skill: number,
  rng: { range(lo: number, hi: number): number },
): Vec3 {
  const r = (yawDeg * Math.PI) / 180
  const dx = Math.cos(r)
  const dy = Math.sin(r)
  const px = -dy
  const py = dx
  let x: number
  let y: number
  if (skill >= 0.5) {
    let ex = enemy[0] - origin[0]
    let ey = enemy[1] - origin[1]
    const l = Math.hypot(ex, ey)
    if (l > 0) {
      ex /= l
      ey /= l
    }
    const along = ex * dx + ey * dy
    const c45 = Math.SQRT1_2 // the source writes 0.7071f (cs_bot.cpp:461), a truncated cos(45deg)
    const size = 100
    const shift = rng.range(-75, 75)
    if (along > c45) {
      x = origin[0] + dx * size + px * shift
      y = origin[1] + dy * size + py * shift
    } else if (along < -c45) {
      x = origin[0] - dx * size + px * shift
      y = origin[1] - dy * size + py * shift
    } else if (ex * px + ey * py > 0) {
      x = origin[0] + px * size + dx * shift
      y = origin[1] + py * size + dy * shift
    } else {
      x = origin[0] - px * size + dx * shift
      y = origin[1] - py * size + dy * shift
    }
  } else {
    const offset = 200
    const side = rng.range(-offset, offset) * 2
    x = origin[0] - dx * offset + px * side
    y = origin[1] - dy * offset + py * side
  }
  return [x, y, origin[2] + rng.range(-50, 50)]
}
