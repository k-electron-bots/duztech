import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'

import { REACQUIRE_HIDDEN_TICKS } from '../src/botattack'
import { noticeAlways } from '../src/botnoticable'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Row 1.236 reacquire port: a sight loss of at most 0.25 s costs no reaction wait; a longer one (m_isEnemyHidden,
// cs_bot_attack.cpp:381-385) costs one reaction time from the return (:430-435), which gates the fire call (:484).
noticeAlways()
const prof = { skill: 0.5, aggression: 1, reactionTime: 0.5, attackDelay: 0, legacy: false }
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
/** Foe 2 is visible for `lead` ticks, then foe 3 replaces it with no gap: ticks from the swap to the first pull. */
function afterSwap(seed: number): number {
  const { g, a, foe, place } = setup()
  g.addPlayer(3, 'c', 'CT', false)
  const foe2 = g.players.get(3) as Player
  const rng = new Rng(seed)
  const put = (who: 2 | 3) => {
    place(true)
    foe2.move.pos = [a.move.pos[0], a.move.pos[1] + RANGE, a.move.pos[2] + (who === 3 ? 0 : -600)]
    foe.move.pos = [a.move.pos[0], a.move.pos[1] + RANGE, a.move.pos[2] + (who === 2 ? 0 : -600)]
    for (const f of [foe, foe2]) {
      f.move.vel = [0, 0, 0]
      f.health = 100000
    }
  }
  for (let i = 0; i < 120; i++) {
    put(2)
    a.move.yaw = 90
    botThink(g, a, rng, prof)
    g.step()
  }
  for (let i = 0; i < 150; i++) {
    put(3)
    a.move.yaw = 90
    botThink(g, a, rng, prof)
    if (a.input.fire) return i
    g.step()
  }
  return -1
}
describe('reacquire (row 1.236)', () => {
  it('a new target waits the reaction time again even with no sight gap', () => {
    for (let seed = 1; seed <= 4; seed++)
      expect(afterSwap(seed)).toBeGreaterThan(Math.round(prof.reactionTime * 100))
  })
  it('uses the source hidden threshold of 0.25 s', () => {
    expect(REACQUIRE_HIDDEN_TICKS).toBe(25)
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
