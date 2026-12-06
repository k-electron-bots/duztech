import { describe, expect, it } from 'vitest'
import { botMemOf, botThink, sniperStats } from '../src/bot'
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
    // Pitch: forward xy length is cos(pitch). Pitch 20 keeps 0.94 (looking), pitch 30 gives 0.866 (not), steep 60 gives 0.5.
    expect(lookingAtMe(180, 100, 0, 0, true, 20)).toBe(true)
    expect(lookingAtMe(180, 100, 0, 0, true, 30)).toBe(false)
    expect(lookingAtMe(180, 100, 0, 0, true, 60)).toBe(false)
    expect(lookingAtMe(180, 100, 0, 0, true, -60)).toBe(false)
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
function scene(botWeapon: string, farWeapon = 'awp') {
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
  const fg = newGun(farWeapon)
  far.guns[1] = fg
  far.slot = 1
  const hold = () => {
    near.move.pos = [a.move.pos[0] - 60, a.move.pos[1] + 400, a.move.pos[2]]
    far.move.pos = [a.move.pos[0] + 60, a.move.pos[1] + 900, a.move.pos[2]]
    for (const f of [near, far]) {
      f.move.vel = [0, 250, 0] // over 200 u/s: always noticed, so the IsNoticable roll (seam off) does not gate the scene
      f.move.yaw = 0 // looking away from the bot
      f.health = 100000
    }
  }
  hold()
  return { g, a, near, far, hold }
}
function fought(botWeapon: string, farWeapon = 'awp') {
  const { g, a, near, far, hold } = scene(botWeapon, farWeapon)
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
  // All four sniper rifles count, on both sides (cs_bot_weapon.cpp:292-305): removing any one from the class breaks one of these.
  for (const id of ['scout', 'g3sg1', 'sg550', 'awp']) {
    it(`a bot carrying a ${id} prefers the far sniper`, () => {
      const r = fought(id)
      expect(r.foe).toBe(r.far)
    })
    it(`a far foe holding a ${id} counts as the sniper threat`, () => {
      const r = fought('awp', id)
      expect(r.foe).toBe(r.far)
    })
  }
  it('a far foe holding a non-sniper rifle is not preferred', () => {
    const r = fought('awp', 'm4a1')
    expect(r.foe).toBe(r.near)
  })
  it('threat stickiness beats the sniper preference: the enemy it is fighting stays the target', () => {
    const { g, a, near, hold } = scene('awp')
    const rng = new Rng(4)
    hold()
    botThink(g, a, rng, prof)
    const m = botMemOf(a)
    if (!m) throw new Error('no mem')
    for (let i = 0; i < 30; i++) {
      m.wasEngaging = true
      m.lastFoe = near
      hold()
      botThink(g, a, rng, prof)
      expect(m.lastFoe).toBe(near)
      g.step()
    }
  })
  it('a bot without a sniper rifle still takes the nearer enemy', () => {
    const r = fought('ak47')
    expect(r.foe).toBe(r.near)
  })
})

// Pooled seam-free fight (30 seeds, 4v4, 60 s, skill 0.6): the guard loadouts carry no sniper rifles, so this is the one
// fight that runs the preference. T bots carry an awp, CT bots an awp or an ak47 by id parity, so awp bots see awp foes and rifle foes together. A-priori bars, written before the first run: an awp
// kills in one body hit and the bots meet often in the arena, so mean kills >= 2 per fight (floor, with headroom under
// the rifle-fight mean of about 4), mean <= 12 as an upper tripwire, no seed with zero kills in more than 3 of 30 seeds, and
// every player stays finite and inside the arena.
describe('sniper-rifle bots in a pooled fight', () => {
  it('4v4 awp and mixed awp-ak47 for 60 s: kills happen, nobody goes NaN or out of the map', () => {
    const kills: number[] = []
    sniperStats.picks = 0
    sniperStats.changed = 0
    for (let seed = 1; seed <= 30; seed++) {
      const g = new Game(loadArena(), seed)
      g.awaitingStart = false
      const rng = new Rng(seed)
      for (let i = 0; i < 4; i++) {
        g.addPlayer(i + 1, `t${i}`, 'T', true)
        g.addPlayer(i + 101, `ct${i}`, 'CT', true)
      }
      let k = 0
      for (let t = 0; t < 60 * 60; t++) {
        // Bots buy a rifle on their first thinks, so hand out the awps after that settles (tick 300).
        if (t === 300)
          for (const p of g.players.values()) {
            const w = newGun(p.team === 'T' || p.id % 2 === 0 ? 'awp' : 'ak47')
            w.reserve = 90
            p.guns[1] = w
            p.slot = 1
          }
        for (const p of g.players.values()) botThink(g, p, rng, 0.6)
        for (const e of g.step()) if (e.t === 'kill') k++
      }
      kills.push(k)
      for (const p of g.players.values()) {
        expect(p.move.pos.every(Number.isFinite)).toBe(true)
        expect(p.move.pos[2]).toBeGreaterThan(-400)
        expect(p.move.pos[0]).toBeGreaterThan(-3100)
        expect(p.move.pos[0]).toBeLessThan(-480)
      }
    }
    console.log(
      'SNKILLS',
      kills.join(' '),
      'picks',
      sniperStats.picks,
      'changed',
      sniperStats.changed,
    )
    // A-priori (written before the run): the path must fire and must change a choice, pooled over the 30 fights.
    expect(sniperStats.picks).toBeGreaterThanOrEqual(10)
    expect(sniperStats.changed).toBeGreaterThanOrEqual(1)
    const mean = kills.reduce((a, b) => a + b, 0) / kills.length
    expect(mean).toBeGreaterThanOrEqual(2)
    expect(mean).toBeLessThanOrEqual(12)
    expect(kills.filter((k) => k === 0).length).toBeLessThanOrEqual(3)
  }, 120000)
})
