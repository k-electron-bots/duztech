import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { eyeHeight } from '../src/movement'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'
import { noticeAlways } from '../src/botnoticable'

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

// Spec 010 B4c wiring: botThink's aim spot is the enemy origin (its posture) plus the lead plus the B4c drop
// scaled by the AIMING bot's own feet offset (cs_bot_update.cpp:47-105), not the old fixed +56/+28 head offset.
// Skill 1 has zero aim error, so after convergence the command points exactly at the spot.
const prof = (skill: number) => ({
  skill,
  aggression: 1,
  reactionTime: 0.2,
  attackDelay: 0,
  legacy: false,
})
interface Opts {
  acc?: number // forced stored accuracy each think (recoil clause pins)
  duckBot?: boolean
  duckFoe?: boolean
  foeVel?: Vec3
}
function duel(weapon: string, opts: Opts = {}) {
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
  const foe = g.players.get(2) as Player
  const gun = newGun(weapon)
  gun.reserve = 90
  a.guns[1] = gun
  a.slot = 1
  const hold = () => {
    foe.move.pos = [a.move.pos[0], a.move.pos[1] + 200, a.move.pos[2]]
    foe.move.vel = opts.foeVel ?? [0, 0, 0]
    foe.move.yaw = -90
    foe.move.ducked = !!opts.duckFoe
    foe.health = 100000
    a.move.ducked = !!opts.duckBot
    if (opts.acc !== undefined) gun.acc = opts.acc
  }
  hold()
  return { g, a, foe, gun, hold }
}

function pitchAfter(weapon: string, wallAbove: number | null, opts: Opts = {}) {
  const { g, a, foe, hold } = duel(weapon, opts)
  const rng = new Rng(7)
  if (wallAbove !== null) {
    const orig = g.map.world
    const wallY = a.move.pos[1] + 100
    g.map.world = {
      ...orig,
      raycast: (o, d, maxDist) => {
        if (Math.abs(d[1]) > 1e-9) {
          const t = (wallY - o[1]) / d[1]
          if (t >= 0 && t <= maxDist && o[2] + d[2] * t > foe.move.pos[2] + wallAbove) return t
        }
        return orig.raycast(o, d, maxDist)
      },
    }
  }
  // The spring steps once per Upkeep (every 4th tick), so convergence takes about 4x the old per-tick warm-up.
  for (let i = 0; i < 40; i++) {
    hold()
    botThink(g, a, rng, prof(1))
    g.tick++ // this fixture does not step the world; the cadence reads the tick
  }
  // Self-coverage: the fixture must have run Upkeep (it holds the aim products once it has).
  expect(botMemOf(a)?.held).not.toBeNull()
  const eyeZ = a.move.pos[2] + eyeHeight(a.move)
  const pitchTo = (z: number) => (-Math.atan2(z - eyeZ, 200) * 180) / Math.PI
  return { a, pitch: a.input.cmd.pitch, pitchTo, foe }
}

describe('botaimspot wiring (spec 010 B4c)', () => {
  it('a sharpshooter rifle aims at the plain origin (pos + 36), not the old +56 head offset', () => {
    const { pitch, pitchTo, foe } = pitchAfter('m4a1', null)
    expect(Math.abs(pitch - pitchTo(foe.move.pos[2] + 36))).toBeLessThan(0.5)
  })
  it('an AWP aims 9 below the origin (pos + 27, cs_bot_update.cpp:63-71)', () => {
    const { pitch, pitchTo, foe } = pitchAfter('awp', null)
    expect(Math.abs(pitch - pitchTo(foe.move.pos[2] + 27))).toBeLessThan(0.5)
  })
  it('a shotgun (m3) aims 9 below the origin like the AWP', () => {
    const { pitch, pitchTo, foe } = pitchAfter('m3', null)
    expect(Math.abs(pitch - pitchTo(foe.move.pos[2] + 27))).toBeLessThan(0.5)
  })
  it('the m249 aims 9 below the origin', () => {
    const { pitch, pitchTo, foe } = pitchAfter('m249', null)
    expect(Math.abs(pitch - pitchTo(foe.move.pos[2] + 27))).toBeLessThan(0.5)
  })
  it('a sniper rifle that is not the AWP (scout) keeps the plain origin at skill 1', () => {
    const { pitch, pitchTo, foe } = pitchAfter('scout', null)
    expect(Math.abs(pitch - pitchTo(foe.move.pos[2] + 36))).toBeLessThan(0.5)
  })
  it('recoil boundary at skill 1: stored accuracy 0.4 keeps the origin, 0.41 drops to the chest', () => {
    // IsActiveWeaponRecoilHigh is m_flAccuracy > 0.4, strict (game_shared/bot/bot.h:352).
    const low = pitchAfter('m4a1', null, { acc: 0.4 })
    expect(Math.abs(low.pitch - low.pitchTo(low.foe.move.pos[2] + 36))).toBeLessThan(0.5)
    const high = pitchAfter('m4a1', null, { acc: 0.41 })
    expect(Math.abs(high.pitch - high.pitchTo(high.foe.move.pos[2] + 27))).toBeLessThan(0.5)
  })
  it('a pistol keeps the origin even with high recoil (the recoil clause exempts pistols)', () => {
    const { pitch, pitchTo, foe } = pitchAfter('usp', null, { acc: 0.9 })
    expect(Math.abs(pitch - pitchTo(foe.move.pos[2] + 36))).toBeLessThan(0.5)
  })
  it('with the head hidden but the chest visible it aims 18 below the origin (pos + 18)', () => {
    // The wall blocks rays crossing above foe z + 54: the +61 head ray crosses at +57, the +48 sight line at
    // +50.5 and the +36 chest at +44.5 (eye is 53 up in the replica).
    const { pitch, pitchTo, foe } = pitchAfter('m4a1', 54)
    expect(Math.abs(pitch - pitchTo(foe.move.pos[2] + 18))).toBeLessThan(0.5)
  })
  it('a ducked TARGET drops the origin to pos + 18 (its own posture)', () => {
    const { pitch, pitchTo, foe } = pitchAfter('m4a1', null, { duckFoe: true })
    expect(Math.abs(pitch - pitchTo(foe.move.pos[2] + 18))).toBeLessThan(0.5)
  })
  it('a crouched AIMING bot halves the drop: AWP aims 4.5 below the standing origin', () => {
    // The feet offset is the bot's own posture (cs_bot_update.cpp:47): 18 crouched, so 0.25 x 18.
    const { pitch, pitchTo, foe } = pitchAfter('awp', null, { duckBot: true })
    expect(Math.abs(pitch - pitchTo(foe.move.pos[2] + 31.5))).toBeLessThan(0.5)
  })
  it('the lead adds to the spot: a rifle leads a strafing enemy (cs_bot_update.cpp:50-56)', () => {
    // Enemy strafing +x at 250 u/s: lead = vel x 0.1 (1/30 s command interval x k 3) = 25u. At 200u out the
    // yaw swings from 90 to atan2(200, 25) = 82.87.
    const { a } = pitchAfter('m4a1', null, { foeVel: [250, 0, 0] })
    const want = (Math.atan2(200, 25) * 180) / Math.PI
    expect(Math.abs(a.input.cmd.yaw - want)).toBeLessThan(0.5)
  })
})
