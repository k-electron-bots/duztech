import type { Game, GameEvent, Player } from './game'
import type { Rng } from './rng'
import type { Vec3 } from './vec'

/**
 * What a bot knows about enemies it cannot see: where it last saw one, and where it last heard one.
 * Nothing else feeds a bot's hunt, so a quiet or distant enemy is invisible to it (no wallhack).
 *
 * Hearing ranges are design choices for bot behavior, not measured reference-game numbers [U]:
 * a footstep carries volume x STEP_RANGE units, a shot SHOT_RANGE (SILENCED_RANGE when silenced).
 * Sound passes walls and is placed with an error that grows with distance.
 */
export const STEP_RANGE = 1200
export const SHOT_RANGE = 2200
export const SILENCED_RANGE = 500
/** Placement error per unit of distance to the sound. */
export const HEAR_ERROR = 0.12
/** Ticks a clue stays worth chasing (60 Hz). */
export const CLUE_TTL = 600

export interface Clue {
  pos: Vec3
  tick: number
}
export interface SenseMem {
  seen: Clue | null
  heard: Clue | null
  /** Spots left to check around the current clue before giving up on it. */
  searchLeft: number
}
const senses = new WeakMap<Player, SenseMem>()
export function senseOf(p: Player): SenseMem {
  let s = senses.get(p)
  if (!s) {
    s = { seen: null, heard: null, searchLeft: 3 }
    senses.set(p, s)
  }
  return s
}

/** Feed the events of one game.step() to every living bot: it hears enemy footsteps and shots in range. */
export function botHear(game: Game, events: readonly GameEvent[], rng: Rng): void {
  for (const e of events) {
    if (e.t !== 'step' && e.t !== 'shot') continue
    const src = game.players.get(e.id)
    if (!src || !src.alive) continue
    const at: Vec3 = e.t === 'shot' ? e.from : src.move.pos
    const range = e.t === 'step' ? e.volume * STEP_RANGE : e.silenced ? SILENCED_RANGE : SHOT_RANGE
    for (const p of game.players.values()) {
      if (!p.bot || !p.alive || p.team === src.team) continue
      const d = Math.hypot(p.move.pos[0] - at[0], p.move.pos[1] - at[1], p.move.pos[2] - at[2])
      if (d > range) continue
      const err = d * HEAR_ERROR
      const est: Vec3 = [at[0] + rng.range(-err, err), at[1] + rng.range(-err, err), at[2]]
      const s = senseOf(p)
      // The same noise source heard again: keep the first fix while the new one falls inside its error, so the bot's
      // route does not jitter with every step it hears. A fix far from the old one (the enemy moved) replaces it.
      const keep =
        s.heard &&
        game.tick - s.heard.tick <= CLUE_TTL &&
        Math.hypot(est[0] - s.heard.pos[0], est[1] - s.heard.pos[1]) < Math.max(160, err * 2)
      if (!(keep && s.heard)) s.searchLeft = 3
      s.heard = { pos: keep && s.heard ? s.heard.pos : est, tick: game.tick }
    }
  }
}

/** The freshest unexpired clue, or null. */
export function freshestClue(p: Player, tick: number): Clue | null {
  const s = senseOf(p)
  const ok = (c: Clue | null): c is Clue => c !== null && tick - c.tick <= CLUE_TTL
  const a = ok(s.seen) ? s.seen : null
  const b = ok(s.heard) ? s.heard : null
  if (a && b) return a.tick >= b.tick ? a : b
  return a ?? b
}

/** Reached the clue and found nothing: forget it so the bot goes back to roaming. */
export function clearClue(p: Player, clue: Clue): void {
  const s = senseOf(p)
  if (s.seen === clue) s.seen = null
  if (s.heard === clue) s.heard = null
  s.searchLeft = 3
}
