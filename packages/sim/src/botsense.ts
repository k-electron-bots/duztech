import { audible } from './botaudible'
import { KNIFE_FORCE_RUN_SECONDS } from './botfire'
import { TICK_RATE } from './constants'
import { addDeath, dangerFor } from './botdanger'
import type { Game, GameEvent, Player } from './game'
import { navFor } from './nav'
import type { Rng } from './rng'
import type { Vec3 } from './vec'

/**
 * What a bot knows about enemies it cannot see: where it last saw one, and where it last heard one.
 * Nothing else feeds a bot's hunt, so a quiet or distant enemy is invisible to it (no wallhack).
 *
 * Ranges, priorities and the noise memory follow the source (botaudible.ts, cs_bot_event.cpp:326-430). Sound passes
 * walls and is placed with an error of up to 0.2 x distance on each axis (400 x dist / 2000).
 * [U] the replica emits a footstep when its step sound plays, the source every frame a running (over 150) player's
 * animation updates; clearClue forgets the noise at once, the source keeps its timestamp for 3 s.
 */
/** Ticks a clue stays worth chasing (60 Hz). */
export const CLUE_TTL = 600

export interface Clue {
  pos: Vec3
  tick: number
  priority: number
}
export interface SenseMem {
  heard: Clue | null
  /** Id of the enemy the bot is fighting (m_enemy), -1 for none; botThink keeps it current. */
  enemyId: number
  /** ForceRun: tick until which the bot may not walk, set by an enemy gun noise (cs_bot_event.cpp:268-272). */
  forceRunUntil: number
}
const senses = new WeakMap<Player, SenseMem>()
export function senseOf(p: Player): SenseMem {
  let s = senses.get(p)
  if (!s) {
    s = { heard: null, enemyId: -1, forceRunUntil: 0 }
    senses.set(p, s)
  }
  return s
}

/** Feed the events of one game.step() to every living bot: it hears enemy footsteps and shots in range. */
export function botHear(game: Game, events: readonly GameEvent[], rng: Rng): void {
  for (const e of events) {
    if (e.t === 'kill') {
      // A bot's death marks the spot as dangerous for its team's routes (the reference does this for bots only).
      const v = game.players.get(e.victim)
      if (v?.bot) addDeath(dangerFor(game, v.team), navFor(game.map), v.move.pos, game.tick)
      continue
    }
    // Row 1.198 [R] (cs_bot_event.cpp:268-272): a gun noise (fired, fired on empty, reload) from a bot's current enemy makes a
    // bot holding a knife run for 5 s. The event goes to each bot; only the one fighting the sender reacts.
    if (e.t === 'shot' || e.t === 'dry' || e.t === 'reload') {
      const senderId = e.id
      for (const p of game.players.values()) {
        if (!p.bot || !p.alive || senseOf(p).enemyId !== senderId) continue
        if (game.gun(p)?.weaponId === 'knife')
          senseOf(p).forceRunUntil = game.tick + KNIFE_FORCE_RUN_SECONDS * TICK_RATE
      }
    }
    if (
      e.t !== 'step' &&
      e.t !== 'shot' &&
      e.t !== 'reload' &&
      e.t !== 'dry' &&
      e.t !== 'zoom' &&
      e.t !== 'fall'
    )
      continue
    const src = game.players.get(e.id)
    // A landing that kills the faller is still heard: the source raises the event after TakeDamage (player.cpp:5431).
    if (!src || (!src.alive && e.t !== 'fall')) continue
    // REGAMEDLL_FIXES (the oracle's build): the landing event needs flFallDamage >= 1 (player.cpp:5416).
    if (e.t === 'fall' && e.dmg < 1) continue
    // Both events are placed at the source player's origin (OnAudibleEvent uses pPlayer->pev->origin).
    const at: Vec3 = src.move.pos
    // A footstep event needs the player running: horizontal speed over 150 (player.cpp:2915-2923).
    // and the gait is only the run gait when the player has not fired for 4 s (m_flLastFired + 4 >= time keeps the
    // walk gait, so no step event; player.cpp:2860-2875).
    if (e.t === 'step') {
      if (Math.hypot(src.move.vel[0], src.move.vel[1]) <= 150) continue
      let lastFired = -1e9
      for (const gn of Object.values(src.guns))
        if (gn) lastFired = Math.max(lastFired, gn.lastShotTick)
      if (game.tick - lastFired <= 4 * TICK_RATE) continue
    }
    const a = audible(
      e.t === 'step'
        ? e
        : e.t === 'shot'
          ? { t: 'shot', weaponId: game.gun(src)?.weaponId ?? '', silenced: e.silenced }
          : { t: e.t === 'fall' ? 'land' : e.t },
    )
    if (!a) continue
    for (const p of game.players.values()) {
      if (!p.bot || !p.alive || p.team === src.team) continue
      const d = Math.hypot(p.move.pos[0] - at[0], p.move.pos[1] - at[1], p.move.pos[2] - at[2])
      if (!(d < a.range)) continue
      const s = senseOf(p)
      // Short-term memory: within 3 s a lower priority noise is ignored, and an equal or higher one only replaces
      // the old fix when it is closer to the listener than the old fix was (cs_bot_event.cpp:376-391).
      const old = s.heard
      if (old && game.tick - old.tick < 3 * TICK_RATE) {
        if (a.priority < old.priority) continue
        const oldD = Math.hypot(
          p.move.pos[0] - old.pos[0],
          p.move.pos[1] - old.pos[1],
          p.move.pos[2] - old.pos[2],
        )
        if (d >= oldD) continue
      }
      const err = (400 * d) / 2000
      const est: Vec3 = [at[0] + rng.range(-err, err), at[1] + rng.range(-err, err), at[2]]
      s.heard = { pos: est, tick: game.tick, priority: a.priority }
    }
  }
}

/** The heard clue while it is still fresh (CLUE_TTL ticks), else null. Only sound feeds it; sight is handled by the fight code. */
export function freshHeard(p: Player, tick: number): Clue | null {
  const c = senseOf(p).heard
  return c && tick - c.tick <= CLUE_TTL ? c : null
}

/** Reached the clue and found nothing: forget it so the bot goes back to roaming. */
export function clearClue(p: Player, clue: Clue): void {
  const s = senseOf(p)
  if (s.heard === clue) s.heard = null
}
