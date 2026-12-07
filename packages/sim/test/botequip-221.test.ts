// Row 1.221: an engaged bot with an empty weapon must reload or re-arm. Source (reference bot code, master, read 12-06):
//  - ReloadCheck cs_bot_weapon.cpp:688-730 has no enemy-visible gate; clip 0 falls through to Reload() except skill > 0.5 + attacking + pistol loaded.
//  - cs_bot_update.cpp:533-536: not safe, not grenade, CBot::IsActiveWeaponOutOfAmmo (clip 0 and reserve 0) -> EquipBestWeapon;
//    :539-541 same while on the knife; EquipBestWeapon (cs_bot_weapon.cpp:440-471) = primary if HasAnyAmmo (clip != 0 or reserve > 0),
//    else pistol, else knife, throttled 5 s by the equip timer that a primary or pistol DoEquip restarts; no skill gate.
// Seed end states of the hunt (601, 104, 105, 351, 355, 606, 852) are the field cases: every alive bot held an empty weapon.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { cadenceEveryFrame, cadenceFirstFrameDue, cadenceReset } from './support/cadence-seam'
import { noticeAlways } from '../src/botnoticable'
import { equipBestDecision } from '../src/botreload'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'

noticeAlways()
const map = loadArena()
function make(skill: number) {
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
  g.freezeUntilTick = 0
  g.phase = 'live'
  const prof = { skill, aggression: 0.5, reactionTime: 0.2, attackDelay: 0, legacy: false }
  const rifle = newGun('m4a1')
  a.guns[1] = rifle
  a.slot = 1
  g.tick = 5000 // well past the round-start safe time
  // enemy 300 u ahead in clear view: the bot is engaged for the whole test
  b.move.pos = [a.move.pos[0], a.move.pos[1] + 300, a.move.pos[2]] as Vec3
  b.health = 1e6
  return { g, a, b, prof, rifle, rng: new Rng(3) }
}
/** Apply what the bot asked for, as the room would (a slot press switches, 0 keeps). */
const apply = (a: Player) => {
  if (a.input.slot !== 0) a.slot = a.input.slot as 1 | 2 | 3
}

describe('equipBestDecision (CCSBot::Update equip checks, EquipBestWeapon)', () => {
  const v = {
    safe: false,
    activeOutOfAmmo: true,
    usingKnife: false,
    primaryAny: true,
    pistolAny: true,
    equipOk: true,
  }
  it('primary first, then pistol, then knife; each needs ammo anywhere in clip or reserve', () => {
    expect(equipBestDecision(v)).toBe('primary')
    expect(equipBestDecision({ ...v, primaryAny: false })).toBe('pistol')
    expect(equipBestDecision({ ...v, primaryAny: false, pistolAny: false })).toBe('knife')
  })
  it('does nothing when safe, when the active weapon still has ammo, or inside the 5 s equip throttle', () => {
    expect(equipBestDecision({ ...v, safe: true })).toBe('none')
    expect(equipBestDecision({ ...v, activeOutOfAmmo: false })).toBe('none')
    expect(equipBestDecision({ ...v, equipOk: false })).toBe('none')
  })
  it('on the knife while not safe it re-equips a gun that has ammo (update.cpp:541-544)', () => {
    expect(equipBestDecision({ ...v, activeOutOfAmmo: false, usingKnife: true })).toBe('primary')
  })
})

/** One Update period in 10 ms frames (bot.cpp:65-80, cs_bot_update.cpp:32-186 nested Update). */
const UPDATE_FRAMES = 12

describe('1.221 through botThink, enemy in view (engaged)', () => {
  // What the bot equips or reloads is decision logic read on single thinks: every think is a full Update (test seam). The timing pins
  // (the 5 s equip throttle) and the seam-off test run at real cadence with a fresh bot whose first think is due.
  beforeEach(() => cadenceEveryFrame())
  afterEach(() => cadenceReset())
  it('seam off: at real cadence an empty rifle with reserve starts the reload within one Update period of the first think', () => {
    cadenceReset()
    const { g, a, prof, rifle, rng } = make(0.5)
    rifle.ammo = 0
    rifle.reserve = 60
    let reload = false
    for (let t = 0; t < UPDATE_FRAMES + 1 && !reload; t++) {
      botThink(g, a, rng, prof)
      reload = a.input.reload
      g.tick++
    }
    expect(reload).toBe(true)
  })
  it('pin 1: clip 0, reserve left, skill 0.5, enemy visible: the reload starts at once', () => {
    const { g, a, prof, rifle, rng } = make(0.5)
    rifle.ammo = 0
    rifle.reserve = 60
    botThink(g, a, rng, prof)
    expect(a.input.reload).toBe(true)
  })
  it('pin 2: skill 0.8 attacking with an empty rifle and a loaded pistol swaps to the pistol', () => {
    const { g, a, prof, rifle, rng } = make(0.8)
    rifle.ammo = 0
    rifle.reserve = 60
    botThink(g, a, rng, prof)
    expect(a.input.slot).toBe(2)
  })
  it('pin 3a: primary 0/0, loaded pistol, skill 0.5 (hunt seed 601): equips the pistol with the enemy in view', () => {
    const { g, a, prof, rifle, rng } = make(0.5)
    rifle.ammo = 0
    rifle.reserve = 0
    botThink(g, a, rng, prof)
    expect(a.input.slot).toBe(2)
  })
  it('pin 3b: pistol 0/0 in hand after a pistol swap, primary 0/60 (hunt seed 351): goes back to the primary without waiting for 5 s unseen', () => {
    const { g, a, prof, rifle, rng } = make(0.5)
    botThink(g, a, rng, prof) // creates the bot mem
    const m = botMemOf(a)
    if (!m) throw new Error('no bot mem')
    rifle.ammo = 0
    rifle.reserve = 60
    const pistol = a.guns[2]
    if (!pistol) throw new Error('no pistol')
    pistol.ammo = 0
    pistol.reserve = 0
    a.slot = 2
    m.pistolHold = true // the bot swapped to the pistol earlier in the fight
    m.equipAt = -1e9
    g.tick++
    botThink(g, a, rng, prof)
    expect(a.input.slot).toBe(1)
    expect(m.pistolHold).toBe(false)
  })
  it('pin 3c: both guns 0/0 (hunt seed 851): the knife comes out and never a no-ammo weapon', () => {
    const { g, a, prof, rifle, rng } = make(0.5)
    rifle.ammo = 0
    rifle.reserve = 0
    const pistol = a.guns[2]
    if (!pistol) throw new Error('no pistol')
    pistol.ammo = 0
    pistol.reserve = 0
    botThink(g, a, rng, prof)
    expect(a.input.slot).toBe(3)
    for (let i = 0; i < 700; i++) {
      apply(a)
      g.tick++
      botThink(g, a, rng, prof)
      expect(a.input.slot === 1 || a.input.slot === 2).toBe(false)
    }
  })
  it('pin 3d: the 5 s equip throttle holds the swap back until the first Update at or after it elapses', () => {
    cadenceFirstFrameDue() // real cadence from a fresh bot: the first think is an Update, the next 12 frames later
    const { g, a, prof, rifle, rng } = make(0.5)
    rifle.ammo = 0
    rifle.reserve = 0
    botThink(g, a, rng, prof) // creates the bot mem; this Update equips the pistol (timer starts)
    apply(a)
    const m = botMemOf(a)
    if (!m) throw new Error('no bot mem')
    const pistol = a.guns[2]
    if (!pistol) throw new Error('no pistol')
    pistol.ammo = 0
    pistol.reserve = 0
    rifle.reserve = 60 // the primary has ammo again: a throttled bot must wait
    // SUPERSEDED: ticks equipAt+499 (blocked) and equipAt+500 (swaps), decisions every tick. Run the clock tick by tick from just before the
    // throttle opens: no swap before equipAt+500, and the swap lands on the first Update at or after it, within one Update period.
    const start = m.equipAt
    let swapAt = -1
    for (let t = start + 450; t <= start + 500 + UPDATE_FRAMES && swapAt < 0; t++) {
      g.tick = t
      a.slot = 2
      botThink(g, a, rng, prof)
      if (a.input.slot === 1) swapAt = t - start
    }
    expect(swapAt).toBeGreaterThanOrEqual(500)
    expect(swapAt).toBeLessThanOrEqual(500 + UPDATE_FRAMES)
  })
})

describe('1.233 reload retry (hunt seed 105: CT ak47 0/30 held the button for 70k ticks, the room only starts a reload on the rising edge)', () => {
  afterEach(() => cadenceReset())
  it('the bot drops the reload button on the Update after sending it, so a refused first try is retried on the next edge', () => {
    // [U] edge retry at real cadence: decisions are Updates (12 frames apart), and the press persists between them (bot.cpp:77-80).
    // SUPERSEDED: the tick after sending (decisions every tick).
    cadenceFirstFrameDue()
    const { g, a, prof, rifle, rng } = make(0.5)
    rifle.ammo = 0
    rifle.reserve = 30
    botThink(g, a, rng, prof)
    expect(a.input.reload).toBe(true)
    a.prevReload = true // the room recorded the press and refused it (mid attack cycle)
    g.tick += UPDATE_FRAMES
    botThink(g, a, rng, prof)
    expect(a.input.reload).toBe(false)
    a.prevReload = false
    g.tick += UPDATE_FRAMES
    botThink(g, a, rng, prof)
    expect(a.input.reload).toBe(true)
  })
})

describe('1.233 no trigger on an empty clip (FireWeaponAtEnemy, cs_bot_weapon.cpp:56-61)', () => {
  const fires = (ammo: number) => {
    const { g, a, prof, rifle, rng } = make(0.5)
    rifle.ammo = ammo
    rifle.reserve = 30
    rifle.nextFireTick = g.tick + 50 // mid attack cycle: the room refuses a reload start for a while
    let n = 0
    for (let i = 0; i < 120; i++) {
      botThink(g, a, rng, prof)
      if (a.input.fire) n++
      g.step()
    }
    return { n, reloadStarted: rifle.reloadDoneTick > 0 }
  }
  it('a loaded rifle fires at the visible enemy', () => {
    expect(fires(30).n).toBeGreaterThan(0)
  })
  it('a rifle with rounds in the clip but mid reload never pulls the trigger (cs_bot_weapon.cpp:56-57)', () => {
    const { g, a, prof, rifle, rng } = make(0.5)
    rifle.ammo = 20
    rifle.reserve = 30
    rifle.reloadDoneTick = g.tick + 100000
    let n = 0
    for (let i = 0; i < 120; i++) {
      botThink(g, a, rng, prof)
      if (a.input.fire) n++
      g.step()
    }
    expect(n).toBe(0)
  })
  it('an empty clip with reserve never pulls the trigger (the reload can start)', () => {
    const r = fires(0)
    expect(r.n).toBe(0)
    expect(r.reloadStarted).toBe(true)
  })
})
