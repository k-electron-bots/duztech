import type { Rng } from './rng'

/**
 * Bot profiles by difficulty. [R] from the stock BotProfile.db (ReGameDLL regamedll/extra/zBot/bot_profiles.zip), see
 * docs/specs/007-bot-fill-difficulty.md. The reference picks a random unused profile whose Difficulty flag matches the
 * level (game_shared/bot/bot_profile.cpp ~575-610); we draw a template with the weight of its profile count (names, weapon
 * preferences, voices and skins are not ported).
 */
export type BotDifficulty = 0 | 1 | 2 | 3
export const BOT_DIFFICULTIES = ['EASY', 'NORMAL', 'HARD', 'EXPERT'] as const

export interface BotTemplate {
  skill: number
  aggression: number
  /** ReactionTime as written in the db (seconds). */
  dbReactionTime: number
  attackDelay: number
}

export const BOT_TEMPLATES: Record<string, BotTemplate> = {
  Elite: { skill: 1, aggression: 1, dbReactionTime: 0.2, attackDelay: 0 },
  Expert: { skill: 0.9, aggression: 0.9, dbReactionTime: 0.2, attackDelay: 0 },
  VeryHard: { skill: 0.8, aggression: 0.8, dbReactionTime: 0.25, attackDelay: 0 },
  Hard: { skill: 0.75, aggression: 0.75, dbReactionTime: 0.25, attackDelay: 0 },
  Tough: { skill: 0.6, aggression: 0.6, dbReactionTime: 0.3, attackDelay: 0.35 },
  Normal: { skill: 0.5, aggression: 0.5, dbReactionTime: 0.4, attackDelay: 0.7 },
  Fair: { skill: 0.25, aggression: 0.3, dbReactionTime: 0.4, attackDelay: 1 },
  Easy: { skill: 0, aggression: 0.2, dbReactionTime: 0.5, attackDelay: 1.5 },
}

/** Template and number of stock profiles per difficulty flag (Tough counts for NORMAL and HARD, Fair for EASY and NORMAL). */
export const DIFFICULTY_POOLS: Record<BotDifficulty, [string, number][]> = {
  0: [
    ['Easy', 36],
    ['Fair', 23],
  ],
  1: [
    ['Normal', 22],
    ['Tough', 20],
    ['Fair', 23],
  ],
  2: [
    ['Hard', 14],
    ['VeryHard', 4],
    ['Tough', 20],
  ],
  3: [
    ['Expert', 10],
    ['Elite', 11],
  ],
}

export interface BotProfile {
  /** 0..1 */
  skill: number
  /** 0..1 */
  aggression: number
  /** Seconds before an enemy in view is attended to (db value minus the 0.1 s think interval, whole 0.1 s steps). */
  reactionTime: number
  /** Seconds after acquiring an enemy before the first shot. */
  attackDelay: number
  /** m_prefersSilencer: drawn per profile, 1 in 3 under REGAMEDLL_FIXES (bot_profile.cpp:270-283). */
  prefersSilencer?: boolean
  /** A plain numeric skill (old callers, tests): the old aim noise and reaction formula. */
  legacy: boolean
}

const THINK = 0.1 // g_flBotFullThinkInterval = 1/10 [R]

export const poolSize = (d: BotDifficulty): number =>
  DIFFICULTY_POOLS[d].reduce((n, [, w]) => n + w, 0)

/** The loader subtracts the think interval, and the enemy queue works in whole think steps (cs_bot_vision.cpp:1079-1090). */
export const effectiveReaction = (db: number): number =>
  Math.floor((db - THINK) / THINK + 0.5 + 1e-9) * THINK

export function pickProfile(d: BotDifficulty, rng: Rng): BotProfile {
  const pool = DIFFICULTY_POOLS[d]
  let r = rng.next() * poolSize(d)
  let name = pool[0]?.[0] as string
  for (const [n, w] of pool) {
    name = n
    if (r < w) break
    r -= w
  }
  const t = BOT_TEMPLATES[name] as BotTemplate
  return {
    skill: t.skill,
    aggression: t.aggression,
    reactionTime: Math.round(effectiveReaction(t.dbReactionTime) * 1000) / 1000,
    attackDelay: t.attackDelay,
    legacy: false,
    prefersSilencer: rng.next() * 3 >= 2,
  }
}

/** A bare numeric skill: reaction (0.45 - 0.2 x skill) s, no attack delay, aggression 0.5, the old aim noise. */
export const legacyProfile = (skill: number): BotProfile => ({
  skill,
  aggression: 0.5,
  reactionTime: 0.45 - skill * 0.2,
  attackDelay: 0,
  legacy: true,
})

/**
 * The reference oracle rig's bot profile [R]: every Duz1-Duz12 bot is the Default block of the rig's cstrike/BotProfile.db
 * (docs/bot-stall-oracle.md, "Bot profile values used"): Skill 50, Aggression 50, ReactionTime 0.5, AttackDelay 0.0,
 * Teamwork 50, no weapon preference. The loader subtracts the think interval from ReactionTime (effectiveReaction).
 * prefersSilencer is drawn per bot in the reference; the harness leaves it off. Used by the jam/stand sampler.
 */
export const ORACLE_DEFAULT_PROFILE: BotProfile = {
  skill: 0.5,
  aggression: 0.5,
  reactionTime: Math.round(effectiveReaction(0.5) * 1000) / 1000,
  attackDelay: 0,
  prefersSilencer: false,
  legacy: false,
}
