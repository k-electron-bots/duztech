import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'

import { REACQUIRE_HIDDEN_TICKS } from '../src/botattack'
import { noticeAlways } from '../src/botnoticable'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import { cadenceReset, edgeBrakeOff } from './support/cadence-seam'

// Row 1.236 reacquire port: a sight loss of at most 0.25 s costs no reaction wait; a longer one (m_isEnemyHidden,
// cs_bot_attack.cpp:381-385) costs one reaction time from the return (:430-435), which gates the fire call (:484).
noticeAlways()
const baseProf = { skill: 0.5, aggression: 1, reactionTime: 0.5, attackDelay: 0, legacy: false }
let prof = baseProf
const RANGE = 300
function setup() {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  const a = g.players.get(1) as Player
  a.move.pos = [-1544, -1030, 224]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  const gun = newGun('m4a1')
  gun.reserve = 900
  gun.ammo = 30
  a.guns[1] = gun
  a.slot = 1
  const foe = g.players.get(2) as Player
  const place = (visible: boolean) => {
    foe.move.pos = [a.move.pos[0], a.move.pos[1] + RANGE, a.move.pos[2] + (visible ? 0 : -600)]
    foe.move.vel = [0, 0, 0]
    foe.move.yaw = -90
    foe.health = 100000
  }
  return { g, a, foe, place }
}
/** Run `lead` visible ticks, `gap` hidden ticks, then visible again; return ticks from the return to the first trigger pull (-1: none in 150). */
function afterReturn(
  lead: number,
  gap: number,
  seed: number,
): { engagedLead: boolean; hiddenOk: boolean; wait: number } {
  const { g, a, place } = setup()
  const rng = new Rng(seed)
  let hiddenOk = true
  let engagedLead = false
  for (let i = 0; i < lead + gap; i++) {
    const vis = i < lead
    place(vis)
    a.move.yaw = 90
    botThink(g, a, rng, prof)
    const eng = !!botMemOf(a)?.wasEngaging
    if (i === lead - 1) engagedLead = eng
    if (!vis && eng) hiddenOk = false
    g.step()
  }
  for (let i = 0; i < 150; i++) {
    place(true)
    a.move.yaw = 90
    botThink(g, a, rng, prof)
    if (a.input.fire) return { engagedLead, hiddenOk, wait: i }
    g.step()
  }
  return { engagedLead, hiddenOk, wait: -1 }
}
// The sim-only ledge edge brake [U] writes yaw from the velocity heading and, with bots moving in 40 ms command chunks, moved this fixture's waits
// (PR C; see botreacquire-brake.test.ts for the brake-on measurement, seeds named, and the brake-off gating pin). The bounds here are unchanged.
beforeEach(() => edgeBrakeOff())
afterEach(() => cadenceReset())
describe('reacquire (row 1.236)', () => {
  it('uses the source hidden threshold of 0.25 s', () => {
    expect(REACQUIRE_HIDDEN_TICKS).toBe(25)
  })
  it('behavioral boundary at Update frames: the hidden time is measured between Updates, an Update that finds him hidden 24 ticks (0.24 s) after the last sight sets no flag, one at 36 ticks (0.36 s) does and the return costs the reaction time', () => {
    // SUPERSEDED: gaps of 25 and 26 ticks (a decision every tick). The source stamps m_lastSawEnemyTimestamp at an Update and compares the
    // time since it at the next Update (cs_bot_attack.cpp:365, threshold 0.25 s), so the pin is in missed Updates: Updates at ticks 12k from
    // the first think; seen at the Update on tick 60, then 1 missed Update (72) and the sight back before 84 => 24 ticks since last saw
    // (<= 25), or 3 missed Updates (72, 84, 96): the flag is set at an Update that runs while he is hidden (cs_bot_attack.cpp:381-385), here the
    // one at tick 96, 36 ticks (> 25) after the last sight; only then does the return cost the reaction time (:430-435).
    for (let seed = 1; seed <= 4; seed++) {
      const oneMiss = afterReturn(61, 20, seed)
      const twoMiss = afterReturn(61, 40, seed)
      expect(oneMiss.wait).toBeGreaterThanOrEqual(0)
      // No reaction wait: the fire call comes within two Update periods plus an Upkeep (the first Update after the return re-aims through the
      // spring, the next one passes the aim gate). SUPERSEDED: < 25 ticks.
      expect(oneMiss.wait).toBeLessThanOrEqual(2 * 12 + 4)
      expect(twoMiss.wait).toBeGreaterThan(Math.round(prof.reactionTime * 100))
    }
  })
  it('attack delay is time since the enemy was acquired, not restarted by a hidden return: the wait is the reaction time only', () => {
    prof = { ...baseProf, attackDelay: 0.7 }
    try {
      for (let seed = 1; seed <= 4; seed++) {
        const r = afterReturn(120, 60, seed)
        expect(r.hiddenOk).toBe(true)
        expect(r.wait).toBeGreaterThan(Math.round(prof.reactionTime * 100))
        expect(r.wait).toBeLessThan(Math.round((prof.reactionTime + prof.attackDelay) * 100))
      }
    } finally {
      prof = baseProf
    }
  })
  it('a short sight loss costs no reaction wait, a long one costs one reaction time', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const short = afterReturn(120, 10, seed)
      const long = afterReturn(120, 60, seed)
      expect(short.engagedLead).toBe(true)
      expect(short.hiddenOk).toBe(true)
      expect(long.hiddenOk).toBe(true)
      expect(short.wait).toBeGreaterThanOrEqual(0)
      expect(short.wait).toBeLessThan(25)
      expect(long.wait).toBeGreaterThan(Math.round(prof.reactionTime * 100))
    }
  })
})
