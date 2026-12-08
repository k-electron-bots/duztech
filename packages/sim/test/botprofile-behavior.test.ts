import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cadenceFirstFrameDue, cadenceReset } from './support/cadence-seam'
import { botThink } from '../src/bot'
import { type BotProfile, pickProfile } from '../src/botprofile'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'
import { noticeAlways } from '../src/botnoticable'

// Single-call fixtures: the first think of a fresh bot is a full Update frame (test seam, later frames run the real cadence).
beforeEach(() => cadenceFirstFrameDue())
afterEach(() => cadenceReset())

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

// Profile values change behavior: reaction + attack delay before the first shot, and the aim error of
// SetAimOffset (cs_bot_weapon.cpp:179-217). A numeric skill keeps the old behavior.
const map = loadArena()
const make = () => {
  const g = new Game(map, 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.step()
  const a = g.players.get(1) as Player
  const b = g.players.get(2) as Player
  a.move.pos = [-1540.68, 35, 224.03]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  const eye: Vec3 = [a.move.pos[0], a.move.pos[1], a.move.pos[2] + 64]
  let at: Vec3 | null = null
  for (const dist of [300, 400, 250, 500, 200]) {
    const c: Vec3 = [a.move.pos[0], a.move.pos[1] + dist, a.move.pos[2]]
    const d = Math.hypot(c[0] - eye[0], c[1] - eye[1], c[2] + 48 - eye[2])
    if (
      map.world.raycast(
        eye,
        [(c[0] - eye[0]) / d, (c[1] - eye[1]) / d, (c[2] + 48 - eye[2]) / d],
        d,
      ) >=
      d - 1
    ) {
      at = c
      break
    }
  }
  if (!at) throw new Error('no clear spot')
  b.move.pos = at
  g.freezeUntilTick = 0
  g.phase = 'live'
  return { g, a, b }
}
const prof = (
  skill: number,
  reactionTime: number,
  attackDelay: number,
  aggression = 0.5,
): BotProfile => ({
  skill,
  aggression,
  reactionTime,
  attackDelay,
  legacy: false,
})
/** Ticks from first sight to the first fire command. */
const firstShot = (p: BotProfile): number => {
  const { g, a } = make()
  const rng = new Rng(2)
  for (let t = 1; t <= 600; t++) {
    g.tick++
    botThink(g, a, rng, p)
    if (a.input.fire) return t
  }
  return 600
}

describe('reaction time and attack delay before the first shot', () => {
  it('waits at least reaction + attack delay after sight', () => {
    expect(firstShot(prof(1, 0.4, 1.5))).toBeGreaterThanOrEqual(190)
    // reaction 0.2 + delay 0.35: the first shot waits the sum (55 ticks): not the delay alone (35), not reaction counted twice (>75).
    // Unchanged by the F4 fix (first sight was already the sum); the fix only changes the wait after a target switch.
    expect(firstShot(prof(1, 0.2, 0.35))).toBeGreaterThanOrEqual(55)
    expect(firstShot(prof(1, 0.2, 0.35))).toBeLessThanOrEqual(65)
    expect(firstShot(prof(1, 0.1, 0))).toBeLessThanOrEqual(25)
  })
  it('an expert profile opens fire well before an easy one', () => {
    const rng = new Rng(1)
    const easy = firstShot(pickProfile(0, rng))
    const expert = firstShot(pickProfile(3, rng))
    expect(expert + 50).toBeLessThan(easy)
  })
})

describe('aim error follows skill (SetAimOffset)', () => {
  const meanErr = (p: BotProfile, seed: number): number => {
    const { g, a, b } = make()
    const rng = new Rng(seed)
    let sum = 0
    let n = 0
    for (let t = 1; t <= 300; t++) {
      g.tick++
      botThink(g, a, rng, p)
      if (t > 60) {
        const dx = b.move.pos[0] - a.move.pos[0]
        const dy = b.move.pos[1] - a.move.pos[1]
        const ideal = (Math.atan2(dy, dx) * 180) / Math.PI
        let e = a.input.cmd.yaw - ideal
        while (e > 180) e -= 360
        while (e < -180) e += 360
        sum += Math.abs(e)
        n++
      }
    }
    return sum / n
  }
  it('skill 1 aims dead on, skill 0 wobbles more than skill 0.75', () => {
    const e1 = meanErr(prof(1, 0.1, 0), 3)
    const e0 = meanErr(prof(0, 0.4, 0), 3)
    const e75 = meanErr(prof(0.75, 0.2, 0), 3)
    expect(e1).toBeLessThan(0.05)
    expect(e0).toBeGreaterThan(e75)
    expect(e0).toBeGreaterThan(1)
  })
})

describe('aggression from the profile', () => {
  // Nothing in sight: the knife (slot 3) stays out during the safe time, 15 + 5 x aggression seconds [R].
  const knifeOut = (aggression: number): boolean => {
    const g = new Game(map, 5)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.addPlayer(2, 'b', 'CT', false)
    g.step()
    const a = g.players.get(1) as Player
    g.freezeUntilTick = g.tick
    g.phase = 'live'
    g.tick += 1800 // 18 s after the freeze: inside 20 s, past 16 s
    botThink(g, a, new Rng(1), prof(0.5, 0.3, 0, aggression))
    return a.input.slot === 3
  }
  it('low aggression ends the safe time sooner (16 s) than high (20 s)', () => {
    expect(knifeOut(0.2)).toBe(false)
    expect(knifeOut(1)).toBe(true)
  })
  it('seam off: through the real cadence the same holds once the first Update has run (13 frames)', () => {
    cadenceReset()
    const real = (aggression: number): boolean => {
      const g = new Game(map, 5)
      g.awaitingStart = false
      g.addPlayer(1, 'a', 'T', true)
      g.addPlayer(2, 'b', 'CT', false)
      g.step()
      const a = g.players.get(1) as Player
      g.freezeUntilTick = g.tick
      g.phase = 'live'
      g.tick += 1800
      const rng = new Rng(1)
      for (let i = 0; i < 13; i++) {
        botThink(g, a, rng, prof(0.5, 0.3, 0, aggression))
        g.step()
      }
      return a.input.slot === 3
    }
    expect(real(0.2)).toBe(false)
    expect(real(1)).toBe(true)
  })
})
