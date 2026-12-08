import { afterEach, describe, expect, it } from 'vitest'
import { botThink } from '../src/bot'
import {
  type AcquireMem,
  acquiredFor,
  acquireUpdate,
  attackDelayElapsed,
  newAcquire,
} from '../src/botacquire'
import { type FireSite, setFireProbe } from '../src/botfireprobe'
import { noticeLive } from '../src/botnoticable'
import { type BotProfile, ORACLE_DEFAULT_PROFILE } from '../src/botprofile'
import { botHear } from '../src/botsense'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import { cadenceReset } from './support/cadence-seam'

// The attack-delay term of FireWeaponAtEnemy (cs_bot_weapon.cpp:51): GetTimeSinceAcquiredCurrentEnemy() >= AttackDelay, the clock being the
// SetEnemy stamp (cs_bot.cpp:370-375) that moves only when the enemy changes. The reaction wait is paid once, in recogSince.
// Stock evidence: the rig's DUZE exit code 4 (attack delay not elapsed) is 0 of 271,436 frames (r1-r8, committed stock-rerun DUZE logs), with
// AttackDelay 0.000 on every line (the rig's Default profile block).
afterEach(() => setFireProbe(null))
// measured 74 switches in these three seeds; the floor leaves room for unrelated changes
const SWITCH_FLOOR = 30
// measured 11 episodes in these five seeds
const EPISODE_FLOOR = 5

type Term = (
  a: AcquireMem,
  tick: number,
  delayTicks: number,
  reactionTicks: number,
  recogSince: number,
) => boolean
// recogSince is the first-sight tick of the engagement; the reaction wait completes at recogSince + reactionTicks (the sim's reaction-queue stand-in).
const real: Term = (a, tick, delay, reaction, recogSince) =>
  attackDelayElapsed(a, tick, delay, recogSince, reaction)
// Mutant 1: the old stand-in, the reaction time subtracted from the acquire age.
const oldReactionSubtraction: Term = (a, tick, delay, reaction) =>
  acquiredFor(a, tick) - reaction >= delay
// Mutant 2: a clock that restarts on every Update (every 12 ticks) instead of on an enemy change.
// Mutant 3: the stamp taken at first visibility (reaction not in the clock): first fire after the delay alone.
const stampAtFirstVisibility: Term = (a, tick, delay) => a.foe >= 0 && tick - a.at >= delay
// Mutant 4: the reaction added to every stamp, also for a same-enemy reacquire after a long sight loss (the bug the review found).
const reactionAlways: Term = (a, tick, delay, reaction, recogSince) =>
  a.foe >= 0 && tick - Math.max(a.at, recogSince + reaction) >= delay
const resetsOnEveryUpdate: Term = (a, tick, delay) =>
  a.foe < 0 ? false : (tick - a.at) % 12 >= delay

/** Property checks on one implementation of the term; returns the names of the checks that fail. */
function failures(term: Term): string[] {
  const bad: string[] = []
  const REACTION = 40
  const FIRST = 100 // first sight; recognition completes at FIRST + REACTION
  // (a) delay 0: never fails for an engaging bot, including the tick of a target switch and just after it.
  {
    const a = newAcquire()
    let ok = true
    for (let t = FIRST; t < 400; t++) {
      const foe = t < 200 ? 7 : t < 300 ? 9 : 7 // switches at 200 and 300
      acquireUpdate(a, t, foe, true, true)
      if (t >= FIRST + REACTION && !term(a, t, 0, REACTION, FIRST)) ok = false
    }
    if (!ok) bad.push('delay0-never-fails-incl-after-switch')
  }
  // (b) delay 35 ticks: fails for 35 ticks after a switch, passes from the 35th tick, holds while the enemy is unchanged, restarts on a new enemy.
  {
    const a = newAcquire()
    const D = 35
    let ok = true
    for (let t = FIRST; t < 500; t++) {
      const foe = t < 250 ? 7 : 9 // switch at 250
      acquireUpdate(a, t, foe, true, true)
      // first sight: reaction + delay (stamp at recognition); after a switch: the delay from the switch tick (target taken as already recognized).
      const since = t < 250 ? t - FIRST - REACTION : t - 250
      if (term(a, t, D, REACTION, FIRST) !== since >= D) ok = false
    }
    if (!ok) bad.push('delay35-fails-then-passes-restarts-on-switch')
  }
  // (c) the same enemy persists through a long sight loss (m_enemy survives it): the acquire stamp stays, recogSince restarts at the return.
  // The delay was served long ago, so the term is true at once on the return (only the reaction wait, a separate gate, is paid again).
  {
    const a = newAcquire()
    const D = 35
    acquireUpdate(a, FIRST, 7, true, true) // first sight
    for (let t = FIRST + 1; t < 200; t++) acquireUpdate(a, t, 7, true, true)
    for (let t = 200; t < 300; t++) acquireUpdate(a, t, null, true, true) // hidden 100 ticks, still chasing: foe kept
    const RETURN = 300
    acquireUpdate(a, RETURN, 7, true, true)
    if (a.foe !== 7 || a.at !== FIRST) bad.push('setup-same-foe-kept')
    if (!term(a, RETURN, D, REACTION, RETURN)) bad.push('same-foe-return-pays-no-delay-again')
    if (!term(a, RETURN + REACTION, D, REACTION, RETURN))
      bad.push('same-foe-return-pays-no-delay-again')
  }
  if (term(newAcquire(), 500, 0, REACTION, 0)) bad.push('no-enemy-false')
  return bad
}

describe('attack-delay term: properties and mutants', () => {
  it('the real term satisfies every property', () => {
    expect(failures(real)).toEqual([])
  })
  it('mutant: the old reaction subtraction is caught (delay 0 fails right after a switch)', () => {
    expect(failures(oldReactionSubtraction)).toContain('delay0-never-fails-incl-after-switch')
  })
  it('mutant: the stamp taken at first visibility (first fire at 0.35 not 0.55) is caught', () => {
    expect(failures(stampAtFirstVisibility)).toContain(
      'delay35-fails-then-passes-restarts-on-switch',
    )
  })
  it('mutant: a clock that restarts on every Update is caught', () => {
    expect(failures(resetsOnEveryUpdate)).toContain('delay35-fails-then-passes-restarts-on-switch')
  })
  it('mutant: the reaction added to the stamp also on a same-enemy reacquire is caught', () => {
    expect(failures(reactionAlways)).toContain('same-foe-return-pays-no-delay-again')
  })
})

/** Run `seeds` default-profile games with the fire probe on and hand every evaluation to `f`. */
function runProbe(
  seeds: number[],
  ticks: number,
  f: (s: FireSite) => void,
  profile: BotProfile = ORACLE_DEFAULT_PROFILE,
): void {
  noticeLive()
  cadenceReset()
  for (const seed of seeds) {
    const g = new Game(loadArena(), seed)
    g.awaitingStart = false
    const rng = new Rng(seed)
    for (let i = 0; i < 6; i++) {
      g.addPlayer(i + 1, `t${i}`, 'T', true)
      g.addPlayer(i + 101, `ct${i}`, 'CT', true)
    }
    setFireProbe(f)
    for (let t = 0; t < ticks; t++) {
      for (const p of g.players.values()) botThink(g, p, rng, profile)
      botHear(g, g.step(), rng)
    }
    setFireProbe(null)
  }
}

describe('attack delay in the running sim (default profile: AttackDelay 0)', () => {
  it('never refuses a recognized, engaging bot on the attack-delay gate (stock code 4 = 0 of 271,436)', () => {
    let engaged = 0
    let refused = 0
    let switches = 0
    const last = new Map<number, number>()
    runProbe([3, 11, 21], 6000, (s) => {
      const prev = last.get(s.bot) ?? -1
      if (s.foe >= 0 && prev >= 0 && s.foe !== prev) switches++
      last.set(s.bot, s.foe)
      if (s.engaging && s.recogOk) {
        engaged++
        if (!s.attackDelayOk) refused++
      }
    })
    expect(engaged).toBeGreaterThan(300)
    // a floor on target switches, so the check cannot pass without exercising the post-switch ticks the old code refused
    expect(switches).toBeGreaterThanOrEqual(SWITCH_FLOOR)
    expect(refused).toBe(0)
  })
  // #899 changes recoil kickDir and flinch impulse origin; the declared 3/11/21/33 sample shifted even though panic entries were 100/100 at #865/#899. Use the fixed seed pool 1-12 so the surprise-delay gate remains exercised across that trajectory change.
  it('the surprise-delay gate is unchanged: it still refuses sometimes, and a refused evaluation never fires', () => {
    let surprised = 0
    let firedWhileSurprised = 0
    runProbe([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 6000, (s) => {
      if (s.engaging && s.recogOk && !s.surpriseOk) {
        surprised++
        if (s.fired) firedWhileSurprised++
      }
    })
    expect(surprised).toBeGreaterThan(0)
    expect(firedWhileSurprised).toBe(0)
  })
  // (b) in the running sim with the Tough profile's attack delay (0.35 s = 35 ticks, DIFFICULTY table): the gate refuses after a switch, and no shot is fired while it refuses.
  it('with attack delay 0.35 (Tough) the gate refuses for a while after acquiring, and a refused evaluation never fires', () => {
    let refused = 0
    let firedWhileRefused = 0
    let passed = 0
    runProbe(
      [3, 11, 21],
      6000,
      (s) => {
        if (!(s.engaging && s.recogOk)) return
        if (s.attackDelayOk) passed++
        else {
          refused++
          if (s.fired) firedWhileRefused++
        }
      },
      { ...ORACLE_DEFAULT_PROFILE, attackDelay: 0.35 },
    )
    expect(refused).toBeGreaterThan(0)
    expect(passed).toBeGreaterThan(0)
    expect(firedWhileRefused).toBe(0)
  })
  // Sim level, Tough attack delay (0.35 s = 35 ticks) with a short reaction (0.1 s): the same enemy leaves sight for over 25 ticks and comes back.
  // The acquire stamp survives (m_enemy persists), so on the return the delay is already served and the first recognized evaluation passes. A
  // mutant that re-stamps at the return would still refuse for 35 ticks after it; it is evaluated on the same recorded episodes.
  it('same enemy, sight lost over 25 ticks, then regained: the delay is not paid again (mutant: re-stamp at the return is refused)', () => {
    const MIN_GAP = 30
    const D = 35
    // Per bot: the acquire stamp seen at the last engaged evaluation. An episode is a return after more than MIN_GAP ticks unengaged with the
    // SAME stamp (the enemy pointer persisted through the loss) and a stamp already older than the delay at the loss.
    type St = { stamp: number; lastEngaged: number; returnAt: number; judged: boolean }
    const st = new Map<number, St>()
    let episodes = 0
    let realRefused = 0
    let mutantRefused = 0
    runProbe(
      [3, 11, 21, 33, 5],
      8000,
      (s) => {
        let m = st.get(s.bot)
        if (!m) {
          m = { stamp: -1, lastEngaged: -1, returnAt: -1, judged: true }
          st.set(s.bot, m)
        }
        if (!s.engaging) return
        if (
          m.lastEngaged >= 0 &&
          s.tick - m.lastEngaged > MIN_GAP &&
          s.acquireAt === m.stamp &&
          m.lastEngaged - m.stamp >= D
        ) {
          m.returnAt = s.tick
          m.judged = false
        } else if (s.acquireAt !== m.stamp) {
          m.judged = true // a new stamp (first sight or a switch): not this episode
        }
        m.stamp = s.acquireAt
        m.lastEngaged = s.tick
        if (!m.judged && s.recogOk) {
          m.judged = true
          episodes++
          if (!s.attackDelayOk) realRefused++
          if (s.tick - m.returnAt < D) mutantRefused++
        }
      },
      { ...ORACLE_DEFAULT_PROFILE, reactionTime: 0.1, attackDelay: 0.35 },
    )
    expect(episodes).toBeGreaterThanOrEqual(EPISODE_FLOOR)
    expect(realRefused).toBe(0)
    // sensitivity: the re-stamp mutant would have refused in these episodes
    expect(mutantRefused).toBeGreaterThanOrEqual(1)
  })
})
