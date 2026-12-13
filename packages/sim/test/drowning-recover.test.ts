import { describe, expect, it } from 'vitest'
import { Game, type GameEvent, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import type { Vec3 } from '../src/vec'

// Row 1.227 (DMG_DROWNRECOVER health give-back on surfacing) [R] source-read, not measured.
// Reference: ReGameDLL player.cpp under REGAMEDLL_FIXES (the lane's oracle config):
// - Drown hits accumulate m_idrowndmg += pev->dmg (player.cpp:3263) only when TakeDamage applied
//   the hit (:3253-3254, FIXES); a killing hit returns FALSE from CBaseMonster::TakeDamage
//   (basemonster.cpp:451-461) and is never accumulated.
// - Every non-waterlevel-3 frame with m_idrowndmg > m_idrownrestored arms the give-back: TBD counter
//   zeroed, DMG_DROWNRECOVER set, DMG_DROWN cleared (:3216-3228). Fully under water zeroes the counter
//   and clears the bit (:3234-3237): the give-back pauses and m_idrownrestored persists.
// - CheckTimeBasedDamage (:5040-5137) pulses when Q_abs(time - m_tbdPrev) >= 2.0f (:5049-5056): at exact
//   10 ms ticks every 200 ticks. m_tbdPrev is stale on the first arming, so the first pulse lands on the
//   surfacing tick itself. Each pulse restores Q_min(m_idrowndmg - m_idrownrestored, 10) (:5082-5087)
//   through TakeHealth, which caps at max_health (cbase.cpp, CBaseEntity::TakeHealth).
// - bDuration = 4 (:5090) is a pulse count, not wall time: it keeps the bit alive 4 pulses after
//   re-arming stops (:5110-5134).
// - Spawn clears both counters, the bit and the counter (:5903-5906); m_tbdPrev is NOT reset.
const map = loadArena()
const WET: Vec3 = [-1800, -600, -250] // water channel (rig: x[-1920,-1664], surface -64, floor -256)

const mk = () => {
  const g = new Game(map, 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.step()
  return { g, a, b }
}

/** Pins the player at pos and steps once, returning the tick's events. */
const stepAt = (g: Game, p: Player, pos: Vec3): GameEvent[] => {
  p.move.pos = [...pos]
  p.move.vel = [0, 0, 0]
  return g.step()
}
const drownEv = (ev: GameEvent[]) => ev.filter((e) => e.t === 'drown')

/** Holds the player under until n drown hits have landed; returns their dmg values. */
const takeDrownHits = (g: Game, p: Player, n: number): number[] => {
  const dmgs: number[] = []
  for (let i = 0; i < 4000 && dmgs.length < n; i++)
    dmgs.push(...drownEv(stepAt(g, p, WET)).map((e) => e.dmg))
  return dmgs
}

describe('drowning health give-back (row 1.227, DMG_DROWNRECOVER)', () => {
  it('+min(remaining, 10) on the surfacing tick itself, then one pulse every 200 ticks until restored', () => {
    const { g, a, b } = mk()
    const dry = [...a.move.pos] as Vec3
    expect(takeDrownHits(g, b, 4)).toEqual([3, 4, 5, 5])
    expect(b.health).toBe(83)
    stepAt(g, b, dry) // T0: surfaced; m_tbdPrev is stale, so the first pulse lands on this very tick
    expect(b.health).toBe(93) // +min(17, 10)
    for (let i = 0; i < 199; i++) {
      stepAt(g, b, dry)
      expect(b.health).toBe(93) // the Q_abs 2.0 s gate: silence for 199 ticks
    }
    stepAt(g, b, dry) // T0+200: the gate opens
    expect(b.health).toBe(100) // +min(7, 10) = 7, fully restored
    for (let i = 0; i < 250; i++) {
      stepAt(g, b, dry)
      expect(b.health).toBe(100) // nothing left to give back: health never moves again
    }
    expect(b.drownDmg).toBe(17) // m_idrowndmg accumulated every applied hit
    expect(b.drownRestored).toBe(17) // m_idrownrestored caught up exactly
  })

  it('the give-back lands exactly on max health, never above (TakeHealth cap, cbase.cpp)', () => {
    const { g, a, b } = mk()
    const dry = [...a.move.pos] as Vec3
    expect(takeDrownHits(g, b, 1)).toEqual([3])
    expect(b.health).toBe(97)
    stepAt(g, b, dry)
    expect(b.health).toBe(100) // +min(3, 10) = 3: exactly 100
    for (let i = 0; i < 400; i++) {
      stepAt(g, b, dry)
      expect(b.health).toBe(100)
    }
    expect(b.drownRestored).toBe(3)
  })

  it('going back under pauses the give-back; re-surfacing resumes it on the same 2.0 s pulse clock', () => {
    const { g, a, b } = mk()
    const dry = [...a.move.pos] as Vec3
    takeDrownHits(g, b, 6) // 27 taken: 3+4+5+5+5+5
    expect(b.health).toBe(73)
    stepAt(g, b, dry) // T0: +10
    expect(b.health).toBe(83)
    for (let i = 0; i < 49; i++) stepAt(g, b, dry) // T0+1..T0+49
    for (let i = 0; i < 201; i++) {
      stepAt(g, b, WET) // T0+50..T0+250: back under, paused (fresh air window: no new hits)
      expect(b.health).toBe(83) // in particular T0+200: the unpaused clock would have fired here
    }
    stepAt(g, b, dry) // T0+251: re-surfaced; the clock is over 200 ticks stale, so the pulse lands now
    expect(b.health).toBe(93) // +min(17, 10), resume from the persisted m_idrownrestored = 10
    for (let i = 0; i < 50; i++) stepAt(g, b, dry) // T0+252..T0+301
    for (let i = 0; i < 49; i++) {
      stepAt(g, b, WET) // T0+302..T0+350: a short dip, paused again
      expect(b.health).toBe(93)
    }
    stepAt(g, b, dry) // T0+351: re-surfaced, but the last pulse was T0+251 and 100 < 200
    expect(b.health).toBe(93) // re-arming does NOT restart the pulse clock
    for (let i = 0; i < 99; i++) {
      stepAt(g, b, dry)
      expect(b.health).toBe(93)
    }
    stepAt(g, b, dry) // T0+451: the clock from the T0+251 pulse reaches 2.0 s
    expect(b.health).toBe(100) // +min(7, 10), fully restored
    expect(b.drownRestored).toBe(27)
  })

  it('a round restart resets both counters and disarms the give-back (player.cpp:5903-5906), survivors included', () => {
    const { g, a, b } = mk()
    const dry = [...a.move.pos] as Vec3
    takeDrownHits(g, b, 3) // 12 taken
    stepAt(g, b, dry) // +10
    expect(b.health).toBe(98)
    expect(b.drownDmg).toBe(12)
    g.startRound() // RestartRound -> Spawn for everyone, survivors keep their kit
    expect(b.health).toBe(100)
    expect(b.drownDmg).toBe(0)
    expect(b.drownRestored).toBe(0)
    expect(b.drownRecover).toBe(false)
    // Past the freeze, a fresh submersion starts the counters from zero: one 3-dmg hit, one +3 pulse.
    while (g.tick < g.freezeUntilTick) {
      g.step()
      expect(b.health).toBe(100) // no leaked recovery fires during the freeze either
    }
    expect(takeDrownHits(g, b, 1)).toEqual([3])
    expect(b.health).toBe(97)
    expect(b.drownDmg).toBe(3) // 3, not 12 + 3: the pre-restart damage is gone
    stepAt(g, b, dry)
    expect(b.health).toBe(100)
    expect(b.drownRestored).toBe(3) // 3, not 10 + 3
  })

  it('after full restoration the bit survives 4 pulses (bDuration 4, :5090); new damage starts a fresh cycle from the persisted counters', () => {
    const { g, a, b } = mk()
    const dry = [...a.move.pos] as Vec3
    takeDrownHits(g, b, 4) // 17 taken
    stepAt(g, b, dry) // T0: +10 -> 93
    for (let i = 0; i < 199; i++) stepAt(g, b, dry)
    stepAt(g, b, dry) // T0+200: +7 -> 100, fully restored, counter initialised to bDuration 4
    expect(b.health).toBe(100)
    expect(b.drownRecover).toBe(true) // the bit lingers
    for (let i = 0; i < 799; i++) stepAt(g, b, dry) // T0+201..T0+999: tail pulses at +400/+600/+800 (4->3->2->1)
    expect(b.drownRecover).toBe(true)
    stepAt(g, b, dry) // T0+1000: the fourth tail pulse (1->0) clears DMG_DROWNRECOVER
    expect(b.drownRecover).toBe(false)
    // A new submersion accumulates onto the persisted counters; surfacing gives back only the new damage.
    expect(takeDrownHits(g, b, 1)).toEqual([3]) // ramp restarted at 3 at the earlier surfacing
    expect(b.health).toBe(97)
    expect(b.drownDmg).toBe(20)
    stepAt(g, b, dry) // tbdPrev is over 200 ticks stale: immediate pulse
    expect(b.health).toBe(100) // +min(20 - 17, 10) = 3
    expect(b.drownRestored).toBe(20)
  })

  it('a killing drown hit is not accumulated (FIXES :3253-3254: TakeDamage returns FALSE on death)', () => {
    const { g, b } = mk()
    expect(takeDrownHits(g, b, 2)).toEqual([3, 4])
    expect(b.health).toBe(93)
    expect(b.drownDmg).toBe(7)
    b.health = 4 // as if earlier combat damage; the next 5-dmg hit kills
    expect(takeDrownHits(g, b, 1)).toEqual([5])
    expect(b.alive).toBe(false)
    expect(b.drownDmg).toBe(7) // unchanged: the killing hit never entered m_idrowndmg
  })
})
