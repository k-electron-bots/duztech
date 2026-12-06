import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import {
  CLOSE_COMBAT_RANGE,
  lookingAtMe,
  pickSniperThreat,
  type ThreatInfo,
} from '../src/botthreat'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Row 1.196 sniper preference [R] (REGAMEDLL_ADD): cs_bot_vision.cpp:787-844 picks the sniper threat, :1008-1024 prefers it when the
// bot carries a sniper rifle itself (IsSniper, cs_bot_weapon.cpp:340), unless a threat in close combat is looking at the bot.
// Quirk kept [R]: threat[t].range holds the SQUARED distance, so the 500 close-combat range is compared to distSq.
const t = (id: number, distSq: number, sniper: boolean, looking: boolean): ThreatInfo => ({
  id,
  distSq,
  sniper,
  lookingAtMe: looking,
})
describe('lookingAtMe (bot.h:412-425)', () => {
  it('the other must face the bot within about 25.8 degrees (cos 0.9) and the bot must see its eye', () => {
    expect(lookingAtMe(180, 100, 0, 0, true)).toBe(true) // other east of us looking west
    expect(lookingAtMe(155, 100, 0, 0, true)).toBe(true) // 25 degrees off
    expect(lookingAtMe(150, 100, 0, 0, true)).toBe(false) // 30 degrees off
    expect(lookingAtMe(180, 100, 0, 0, false)).toBe(false)
    expect(lookingAtMe(0, 100, 0, 0, true)).toBe(false)
  })
  it('the dot uses the x,y of the 3D-normalised offset, so height lowers it', () => {
    expect(lookingAtMe(180, 100, 0, 30, true)).toBe(true) // 100/104.4 = 0.958
    expect(lookingAtMe(180, 100, 0, 60, true)).toBe(false) // 100/116.6 = 0.857
  })
})
describe('pickSniperThreat', () => {
  it('a bot without a sniper rifle has no preference', () => {
    expect(pickSniperThreat(false, [t(1, 900, false, false), t(2, 4000, true, true)])).toBeNull()
  })
  it('no sniper threat visible: no preference', () => {
    expect(pickSniperThreat(true, [t(1, 900, false, true)])).toBeNull()
  })
  it('the only sniper threat is preferred over a nearer non-sniper', () => {
    expect(pickSniperThreat(true, [t(1, 900, false, false), t(2, 40000, true, false)])).toBe(2)
  })
  it('a sniper aiming at the bot beats a nearer sniper that is not; two aiming: the closest', () => {
    expect(pickSniperThreat(true, [t(1, 10000, true, false), t(2, 90000, true, true)])).toBe(2)
    expect(pickSniperThreat(true, [t(1, 90000, true, true), t(2, 10000, true, true)])).toBe(2)
    expect(pickSniperThreat(true, [t(1, 90000, true, true), t(2, 10000, true, false)])).toBe(1)
  })
  it('two snipers, neither aiming: the closest', () => {
    expect(pickSniperThreat(true, [t(1, 90000, true, false), t(2, 10000, true, false)])).toBe(2)
  })
  it('a close-combat threat looking at the bot wins over the sniper; the range is the SQUARED distance under 500 (strict)', () => {
    expect(CLOSE_COMBAT_RANGE).toBe(500)
    expect(pickSniperThreat(true, [t(1, 499, false, true), t(2, 40000, true, false)])).toBe(1)
    expect(pickSniperThreat(true, [t(1, 500, false, true), t(2, 40000, true, false)])).toBe(2)
    expect(pickSniperThreat(true, [t(1, 499, false, false), t(2, 40000, true, false)])).toBe(2)
  })
})

const prof = { skill: 0.9, aggression: 1, reactionTime: 0.2, attackDelay: 0, legacy: false }
function scene(botWeapon: string) {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'near', 'CT', false)
  g.addPlayer(3, 'far', 'CT', false)
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  const a = g.players.get(1) as Player
  const near = g.players.get(2) as Player
  const far = g.players.get(3) as Player
  a.move.pos = [-1544, -1030, 224]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  const bg = newGun(botWeapon)
  bg.reserve = 90
  a.guns[1] = bg
  a.slot = 1
  const ng = newGun('ak47')
  near.guns[1] = ng
  near.slot = 1
  const fg = newGun('awp')
  far.guns[1] = fg
  far.slot = 1
  const hold = () => {
    near.move.pos = [a.move.pos[0] - 60, a.move.pos[1] + 400, a.move.pos[2]]
    far.move.pos = [a.move.pos[0] + 60, a.move.pos[1] + 900, a.move.pos[2]]
    for (const f of [near, far]) {
      f.move.vel = [0, 0, 0]
      f.move.yaw = 0 // looking away from the bot
      f.health = 100000
    }
  }
  hold()
  return { g, a, near, far, hold }
}
function fought(botWeapon: string) {
  const { g, a, near, far, hold } = scene(botWeapon)
  const rng = new Rng(4)
  for (let i = 0; i < 40; i++) {
    hold()
    botThink(g, a, rng, prof)
    g.step()
  }
  return { foe: botMemOf(a)?.lastFoe, near, far }
}
describe('sniper preference wired into botThink', () => {
  it('a bot carrying a sniper rifle targets the far enemy sniper over the nearer rifleman', () => {
    const r = fought('awp')
    expect(r.foe).toBe(r.far)
  })
  it('a bot without a sniper rifle still takes the nearer enemy', () => {
    const r = fought('ak47')
    expect(r.foe).toBe(r.near)
  })
})
