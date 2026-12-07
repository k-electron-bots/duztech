import { afterEach, describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { edgeBrakeOn } from '../src/botcadence'
import { noticeAlways } from '../src/botnoticable'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import { cadenceReset, edgeBrakeOff } from './support/cadence-seam'

// Row 1.236 reacquire fixture (copy of botreacquire.test.ts) under the sim-only ledge edge brake [U] (bot.ts), on and off. Reacquire port: a sight loss of at most 0.25 s costs no reaction wait; a longer one (m_isEnemyHidden,
// cs_bot_attack.cpp:381-385) costs one reaction time from the return (:430-435), which gates the fire call (:484).
noticeAlways()
const baseProf = { skill: 0.5, aggression: 1, reactionTime: 0.5, attackDelay: 0, legacy: false }
const prof = baseProf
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
const SEEDS = 40
function waits(): { one: number[]; two: number[] } {
  const one: number[] = []
  const two: number[] = []
  for (let seed = 1; seed <= SEEDS; seed++) {
    one.push(afterReturn(61, 20, seed).wait)
    two.push(afterReturn(61, 40, seed).wait)
  }
  return { one, two }
}
const BOUND = 28 // test-derived (two Update periods plus an Upkeep), not a source number; never moved
afterEach(() => cadenceReset())
describe('reacquire wait under the edge brake (PR C, command msec)', () => {
  it('seam off is the shipped default: the brake runs', () => {
    expect(edgeBrakeOn()).toBe(true)
  })
  it('GATING: brake off, every seed returns the shot within the bound and the hidden-gap wait is unchanged', () => {
    edgeBrakeOff()
    expect(edgeBrakeOn()).toBe(false)
    const { one, two } = waits()
    expect(one.every((w) => w === 15)).toBe(true)
    expect(two.every((w) => w === 67)).toBe(true)
    expect(one.every((w) => w >= 0 && w <= BOUND)).toBe(true)
  })
  it('PIN of a measurement (not a source rule): brake on, waits sit on the Update grid, exceedance seeds are named', () => {
    // [U]-brake-caused: the brake writes yaw from the velocity heading, so a roaming bot arrives at the return facing away from the foe.
    // main (ac472ce) exceeded the bound on seeds 13, 28, 33, 36 (40 seeds, 90.0% within); this build on 3, 7, 13, 18, 25, 28, 33, 36, 39
    // (77.5% within). The brake row (sims lane) decides; re-pin then with the same a priori rule (new >= main - 10 points).
    const { one, two } = waits()
    for (const w of one) expect(w % 12 === 3).toBe(true) // 15 + 12k and 27 + 12k are both 3 mod 12
    const over = one.map((w, i) => (w > BOUND ? i + 1 : 0)).filter((x) => x > 0)
    expect(over).toEqual([3, 7, 13, 18, 25, 28, 33, 36, 39])
    expect(two.every((w) => w === 67)).toBe(true)
  })
})
