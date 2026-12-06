import type { Rng } from './rng'

/** Which of the five visibility probes (cs_bot_vision.cpp:256-300 IsVisible) reached the bot's eye. */
export interface VisibleParts {
  chest: boolean
  head: boolean
  left: boolean
  right: boolean
  feet: boolean
}

export interface NoticeInput {
  parts: VisibleParts
  /** Origin to origin distance. */
  range: number
  /** Speed of the enemy in u/s (length of its velocity). */
  speed: number
  crouching: boolean
  /** Bot skill, 0..1. */
  skill: number
  /** Seconds since the bot's last attention update (m_attentionInterval). */
  deltaT: number
}

/** Cover weights, percent of the player (cs_bot_vision.cpp:1175-1199). [R] */
export const COVER_CHANCE = { chest: 40, head: 10, left: 20, right: 20, feet: 10 } as const
/**
 * The attention interval in ticks. [R] UpdateReactionQueue (which restarts m_attentionInterval, cs_bot_vision.cpp:1054)
 * runs from CCSBot::Update, the full think at g_flBotFullThinkInterval = 1/10 s (bot.h:37, bot.cpp:73). The replica thinks every
 * tick, so it rolls noticing once per 10 ticks per bot with deltaT = 10 / TICK_RATE = 0.1 s and holds the result between rolls.
 */
export const ATTENTION_TICKS = 10

const NOTICE_QUANTUM = 0.25
const CLOSE_RANGE = 300
const FAR_RANGE = 1000
const RUN_SPEED = 200
const WALK_SPEED = 30
const MIN_CHANCE = 0.1

/**
 * The percent chance CCSBot::IsNoticable gives a visible enemy (cs_bot_vision.cpp:1158-1291), or 100 for a running player
 * (the source returns true without a roll). [R]
 */
export function noticeChance(i: NoticeInput): number {
  if (i.speed * i.speed > RUN_SPEED * RUN_SPEED) return 100
  let cover = 0
  for (const k of ['chest', 'head', 'left', 'right', 'feet'] as const)
    if (i.parts[k]) cover += COVER_CHANCE[k]
  const rangeMod =
    i.range < CLOSE_RANGE
      ? 0
      : i.range > FAR_RANGE
        ? 1
        : (i.range - CLOSE_RANGE) / (FAR_RANGE - CLOSE_RANGE)
  let closeChance: number
  let farChance: number
  if (i.speed * i.speed > WALK_SPEED * WALK_SPEED) {
    closeChance = i.crouching ? 90 : 100
    farChance = i.crouching ? 60 : 75
  } else {
    closeChance = i.crouching ? 80 : 100
    farChance = i.crouching ? 5 : 10
  }
  const disposition = closeChance + (farChance - closeChance) * rangeMod
  let chance = (disposition * cover) / 100
  chance *= 0.5 + 0.5 * i.skill
  chance *= i.deltaT / NOTICE_QUANTUM
  return chance < MIN_CHANCE ? MIN_CHANCE : chance
}

/** IsNoticable: a running player is always noticed with no roll, otherwise one 0..100 roll strictly under the chance. [R] */
export function isNoticable(i: NoticeInput, rng: Rng): boolean {
  if (i.speed * i.speed > RUN_SPEED * RUN_SPEED) return true
  return rng.range(0, 100) < noticeChance(i)
}

/**
 * Test seam, default OFF (noticing is live in production). When `always` is set the notice roll is skipped and every visible
 * enemy counts as noticed at once: exactly the IsNoticable gate (roll and hold), nothing else in sensing. Legacy duel suites
 * opt in per file with noticeAlways(); the wiring tests in botnoticable.test.ts run with it off.
 */
export const noticeConfig = { always: false }
/** Opt the calling test file out of the notice roll (module state is per test file). */
export function noticeAlways(): void {
  noticeConfig.always = true
}
/** Put the notice roll back on (the production path) for the rest of the file or until the next noticeAlways(). */
export function noticeLive(): void {
  noticeConfig.always = false
}
