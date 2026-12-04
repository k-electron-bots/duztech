import { describe, expect, it } from 'vitest'
import { botThink } from '../src/bot'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { eyeHeight } from '../src/movement'
import { Rng } from '../src/rng'

// Spec 010 B4c wiring: botThink's aim spot is the source origin (pos + 36 standing) plus the B4c drop from
// cs_bot_update.cpp:47-105, not the old fixed +56/+28 head offset. Skill 1 has zero aim error, so after
// convergence cmd.pitch points exactly at the spot.
const prof = (skill: number) => ({
  skill,
  aggression: 1,
  reactionTime: 0.2,
  attackDelay: 0,
  legacy: false,
})
function duel(weapon: string) {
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
  const hold = () => {
    foe.move.pos = [a.move.pos[0], a.move.pos[1] + 200, a.move.pos[2]]
    foe.move.vel = [0, 0, 0]
    foe.move.yaw = -90
    foe.health = 100000
  }
  hold()
  const gun = newGun(weapon)
  gun.reserve = 90
  a.guns[1] = gun
  a.slot = 1
  return { g, a, foe, hold }
}

/** The converged aim pitch at skill 1 (zero aim error), and the pitch that would point at z on the foe. */
function pitchAfter(weapon: string, wallAbove: number | null) {
  const { g, a, foe, hold } = duel(weapon)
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
  for (let i = 0; i < 40; i++) {
    hold()
    botThink(g, a, rng, prof(1))
  }
  const eyeZ = a.move.pos[2] + eyeHeight(a.move)
  const pitchTo = (z: number) => (-Math.atan2(z - eyeZ, 200) * 180) / Math.PI
  return { pitch: a.input.cmd.pitch, pitchTo, foe }
}

describe('botaimspot wiring (spec 010 B4c)', () => {
  it('a sharpshooter rifle aims at the plain origin (pos + 36), not the old +56 head offset', () => {
    const { pitch, pitchTo, foe } = pitchAfter('m4a1', null)
    expect(Math.abs(pitch - pitchTo(foe.move.pos[2] + 36))).toBeLessThan(0.5)
  })
  it('an AWP aims 9 below the origin (pos + 27, cs_bot_update.cpp:99-101)', () => {
    const { pitch, pitchTo, foe } = pitchAfter('awp', null)
    expect(Math.abs(pitch - pitchTo(foe.move.pos[2] + 27))).toBeLessThan(0.5)
  })
  it('with the head hidden but the chest visible it aims 18 below the origin (pos + 18, :94-97)', () => {
    // The wall blocks rays crossing above foe z + 54: the +61 head ray crosses at +57, the +48 sight line at +50.5 and the +36 chest at +44.5 (eye is 53 up in the replica).
    const { pitch, pitchTo, foe } = pitchAfter('m4a1', 54)
    expect(Math.abs(pitch - pitchTo(foe.move.pos[2] + 18))).toBeLessThan(0.5)
  })
})
