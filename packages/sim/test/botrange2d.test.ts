import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { cadenceEveryFrame, cadenceReset } from './support/cadence-seam'
import { noticeAlways } from '../src/botnoticable'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

noticeAlways()
// Decision logic (who is engaged, which way it moves), not a duration: every tick is a full Update (test seam). The headline runs at real cadence.
beforeEach(() => cadenceEveryFrame())
afterEach(() => cadenceReset())

// cs_bot_attack.cpp:492: the range band compares toEnemy.Length2D(), the flat distance between the two origins.
// The sim measured the 3D distance from the eye to the enemy's sight point, so an enemy on another level read too far.
const map = loadArena()
const prof = { skill: 0.5, aggression: 0.5, reactionTime: 0.2, attackDelay: 0, legacy: false }

function firstForward(seed: number, flat: number, dz: number, maxTicks = 1) {
  const g = new Game(map, 5)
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
  const o = g.players.get(2) as Player
  o.move.pos = [a.move.pos[0], a.move.pos[1] + flat, a.move.pos[2] + dz]
  o.move.yaw = -90
  const rng = new Rng(seed)
  for (let t = 0; t < maxTicks; t++) {
    botThink(g, a, rng, prof)
    if (botMemOf(a)?.wasEngaging) break
    g.step()
  }
  const m = botMemOf(a)
  return {
    fwd: a.input.cmd.forward,
    engaged: m?.wasEngaging === true,
    dodges: m?.attack.dodges === true,
    dodgeState: m?.attack.dodgeState ?? 0,
  }
}

describe('attack range band uses the flat distance (cs_bot_attack.cpp:492)', () => {
  it('an enemy 330 u away on the flat but 480 u above is inside the band: no advance', () => {
    let engaged = 0
    let dodgers = 0
    let advance = 0
    for (let seed = 1; seed <= 40; seed++) {
      const r = firstForward(seed, 330, 480)
      if (r.engaged) engaged++
      if (r.engaged && r.dodges) dodgers++
      if (r.engaged && r.dodges && r.fwd > 0) advance++
    }
    expect(engaged).toBe(40) // the setup is a real sighting
    expect(dodgers).toBeGreaterThan(10)
    expect(advance).toBe(0)
  })
  it('the 2000 u dodge cut-off is flat too: 1900 u flat and 700 u up (3D over 2000) still dodges', () => {
    // Flat 1900 is inside the 2000 cut-off; the 3D distance (about 2025) is not.
    let dodging = 0
    let engaged = 0
    for (let seed = 1; seed <= 40; seed++) {
      const r = firstForward(seed, 1900, 700)
      if (r.engaged) engaged++
      if (r.engaged && r.dodgeState !== 0) dodging++
    }
    expect(engaged).toBeGreaterThan(20)
    expect(dodging).toBeGreaterThan(0)
  })
  it('seam off: at real cadence the flat-range sighting is engaged within two Update periods and does not advance', () => {
    cadenceReset()
    let engaged = 0
    let advance = 0
    for (let seed = 1; seed <= 20; seed++) {
      const r = firstForward(seed, 330, 480, 24)
      if (r.engaged) engaged++
      if (r.engaged && r.dodges && r.fwd > 0) advance++
    }
    expect(engaged).toBe(20)
    expect(advance).toBe(0)
  })
})
