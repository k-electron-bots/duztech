import { describe, expect, it } from 'vitest'
import { Game, type GameEvent } from '../src/game'
import {
  type FireInput,
  currentSpread,
  deployGun,
  newGun,
  secondaryAttack,
  tickGun,
  tryBurstFollowUp,
  tryFire,
} from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

// Famas burst mode, oracle tap-pair capture 12-04 (#364, weapons-burst-famas): one press
// fires 3 rounds at P, P+5, P+15 and the primary gate reopens at P+56. Source mechanism
// (wpn_famas.cpp FamasFire + weapons.cpp:813-876 FireRemaining): burst cycletime 0.55f
// (float32 countdown crosses at 56, the ledger 1.201 shift class), round 2 scheduled at
// m_flFamasShoot = time + 0.05, round 3 at +0.1 after round 2 (nexttime 0.1f, strict >).
const rng = new Rng(1)
const input = (tick: number, edge: boolean): FireInput => ({
  tick,
  seed: 0,
  speed2d: 0,
  onGround: true,
  ducked: false,
  yaw: 0,
  pitch: 0,
  trigger: edge,
  triggerEdge: edge,
  rng,
})

/** Shots (tick list) when the famas trigger is pressed on each of `presses` ticks. */
function shotTicks(burst: boolean, presses: number[], until = 400): number[] {
  const g = newGun('famas')
  if (burst) secondaryAttack(g, 0)
  const shots: number[] = []
  for (let t = 1; t <= until; t++) {
    tickGun(g, t)
    const follow = tryBurstFollowUp(g, input(t, false))
    if (follow) shots.push(t)
    else if (tryFire(g, input(t, presses.includes(t)))) shots.push(t)
  }
  return shots
}

describe('famas burst mode (oracle tap-pair weapons-burst-famas)', () => {
  it('pins the numbers: 3 rounds at +0/+5/+15, 0.3 s toggle gate, 56-frame burst gate', () => {
    expect(weapon('famas').burst).toEqual({
      rounds: 3,
      spacingTicks: [5, 10],
      gateTicks: 56,
      toggleTicks: 31, // wpn_famas.cpp:88 stores +0.3f; the float32 countdown crosses at 31 (fire-countdown.test.ts)
      // Round 1 hits harder (weapons.h FAMAS_DAMAGE_BURST 34 vs FAMAS_DAMAGE 30);
      // FireRemaining follow-ups use the plain 30 with the 0.96 range modifier.
      round1Damage: 34,
      followUpDamage: 30,
      followUpRangeMod: 0.96,
      // Follow-ups fly with m_fBurstSpread, the spread captured at round 1 (the burst
      // branch skips the auto mode's +0.01 cone addition, wpn_famas.cpp:121).
      round1Spread: true,
      spreadAdjust: -0.01,
    })
  })

  it('attack2 toggles burst on and off, with a 0.3 s gate between toggles', () => {
    const g = newGun('famas')
    expect(g.burstMode).toBe(false)
    secondaryAttack(g, 100)
    expect(g.burstMode).toBe(true)
    secondaryAttack(g, 129) // inside the 0.3 s gate: eaten
    expect(g.burstMode).toBe(true)
    secondaryAttack(g, 130) // +30: the 0.3f countdown has not crossed yet, eaten
    expect(g.burstMode).toBe(true)
    secondaryAttack(g, 131) // +31: crossed, toggles off
    expect(g.burstMode).toBe(false)
  })

  it('one press fires exactly 3 rounds at P, P+5, P+15 (literal oracle ticks)', () => {
    expect(shotTicks(true, [100])).toEqual([100, 105, 115])
  })

  it('the primary gate reopens at P+56: a press at +55 is refused, +56 fires a full burst', () => {
    expect(shotTicks(true, [100, 155])).toEqual([100, 105, 115]) // +55 refused
    expect(shotTicks(true, [100, 156])).toEqual([100, 105, 115, 156, 161, 171])
  })

  it('a burst drops the clip by 3 and leaves 22 in the mag', () => {
    const g = newGun('famas')
    secondaryAttack(g, 0)
    tryFire(g, input(100, true))
    for (let t = 101; t <= 120; t++) {
      tickGun(g, t)
      tryBurstFollowUp(g, input(t, false))
    }
    expect(g.ammo).toBe(22)
  })

  it('the burst gate runs from the press and also gates the toggle (both set to the 0.55 cycle)', () => {
    const g = newGun('famas')
    secondaryAttack(g, 0)
    tryFire(g, input(100, true))
    expect(g.nextFireTick).toBe(156)
    for (let t = 101; t <= 120; t++) {
      tickGun(g, t)
      tryBurstFollowUp(g, input(t, false)) // the burst completes at +15, long before the gate
    }
    expect(g.burstLeft).toBe(0)
    // FamasFire sets m_flNextPrimaryAttack = m_flNextSecondaryAttack = GetNextAttackDelay(0.55):
    // a toggle at +55 is eaten, at +56 it goes through.
    secondaryAttack(g, 155)
    expect(g.burstMode).toBe(true)
    secondaryAttack(g, 156)
    expect(g.burstMode).toBe(false)
  })

  it('burst round 1 uses the 34 burst damage; follow-ups use 30 x 0.96', () => {
    const w = weapon('famas')
    expect(w.burst?.round1Damage).toBe(34) // weapons.h FAMAS_DAMAGE_BURST
    expect(w.burst?.followUpDamage).toBe(30) // weapons.h FAMAS_DAMAGE (FireRemaining)
    expect(w.burst?.followUpRangeMod).toBe(0.96) // FAMAS_RANGE_MODIFER
  })

  it('auto mode is untouched: no burst def use without the toggle, cycle stays 9 frames', () => {
    const g = newGun('famas')
    expect(tryFire(g, input(100, true))).not.toBeNull()
    expect(g.burstLeft).toBe(0)
    expect(g.nextFireTick).toBe(109)
  })
})

describe('famas burst behaviour pins (12-04 review: kill the def-literal mutants)', () => {
  it('follow-ups add no punch and the shots counter stays 1 through the burst (capture)', () => {
    // weapons-burst-famas: the pitch from round 1 only decays through the burst (0.625 ->
    // 0.185 at P+5 -> 0 at P+8); FireRemaining (weapons.cpp:813-876) never calls KickBack
    // and never writes m_iShotsFired.
    const g = newGun('famas')
    secondaryAttack(g, 0)
    tryFire(g, input(100, true))
    const p1 = g.punchPitch
    expect(p1).toBeGreaterThan(0) // round 1 kicks
    expect(g.shots).toBe(1)
    for (let t = 101; t <= 120; t++) {
      tickGun(g, t)
      tryBurstFollowUp(g, input(t, false))
      expect(g.punchPitch).toBeLessThanOrEqual(p1 + 1e-9)
    }
    expect(g.burstLeft).toBe(0)
    expect(g.ammo).toBe(22)
    expect(g.shots).toBe(1)
  })

  it('the burst spread capture skips the auto +0.01 cone (spreadAdjust, wpn_famas.cpp:121)', () => {
    const w = weapon('famas')
    // The capture happens at the press, at the 0.2 deploy accuracy, before the shot advances the ladder.
    const pre = newGun('famas')
    const autoCone = currentSpread(w, pre, { speed2d: 0, onGround: true, ducked: false })
    expect(autoCone).toBeCloseTo(0.02 * 0.2 + 0.01, 9)
    const g = newGun('famas')
    secondaryAttack(g, 0)
    tryFire(g, input(100, true))
    expect(g.burstSpread).toBeCloseTo(autoCone - 0.01, 9)
    expect(g.burstSpread).toBeCloseTo(0.02 * 0.2, 9)
  })

  it('follow-up rays fly at the captured round-1 spread, not the glock flat 0.05', () => {
    // Max perpendicular offset over 500 seeds sits at the captured 0.004 spread; the glock
    // FireRemaining fallback (0.05) would push it to ~0.07.
    let maxOff = 0
    for (let seed = 0; seed < 500; seed++) {
      const g = newGun('famas')
      secondaryAttack(g, 0)
      tryFire(g, { ...input(100, true), seed })
      tickGun(g, 105)
      g.punchPitch = 0
      g.punchYaw = 0 // measure the ray against the plain forward
      const rays = tryBurstFollowUp(g, { ...input(105, false), seed })
      if (!rays) throw new Error('no follow-up')
      const [x, y, z] = rays[0] as [number, number, number]
      maxOff = Math.max(maxOff, Math.hypot(y, z) / x)
    }
    expect(maxOff).toBeGreaterThan(0.001)
    expect(maxOff).toBeLessThan(0.015)
  })

  it('through Game: round 1 deals 34 x 0.96, follow-ups 30 x 0.96 (kills the 18 / 0.9 / no-branch mutants)', () => {
    const map = loadArena()
    const g = new Game(map, 7)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    const b = g.addPlayer(2, 'b', 'CT')
    g.step()
    a.guns[1] = newGun('famas')
    a.slot = 1
    deployGun(a.guns[1], g.tick)
    a.move.pos = [-1544, -1030, 224]
    b.move.pos = [-2426, 200, 224] // 1513.5u of clear ground: 0.96^3.0271 = 0.88376
    a.armor = 0
    b.armor = 0
    a.health = 100000
    b.health = 100000
    for (let i = 0; i < 90; i++) g.step() // deploy over
    const gun = a.guns[1]
    if (!gun) throw new Error('no gun')
    secondaryAttack(gun, g.tick)
    const eye = g.eyePos(a)
    const dx = b.move.pos[0] - eye[0]
    const dy = b.move.pos[1] - eye[1]
    const dz = b.move.pos[2] + 40 - eye[2]
    const aim = {
      yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
      pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
    }
    // Normalise out the hit-group multiplier (chest 1, stomach 1.25, head 4) so the pin reads the base chain.
    const mult: Record<string, number> = { chest: 1, stomach: 1.25, head: 4 }
    const dmg = (ev: GameEvent[]) =>
      ev
        .filter((e): e is Extract<GameEvent, { t: 'hit' }> => e.t === 'hit')
        .map((e) => Math.round(e.dmg / (mult[e.group as string] ?? 1)))
    a.input = { ...a.input, fire: true, firePresses: 1, cmd: { ...a.input.cmd, ...aim } }
    const round1 = dmg(g.step())
    a.input = { ...a.input, fire: false, firePresses: 0 }
    const followUps: number[] = []
    for (let t = 0; t < 20; t++) {
      gun.punchPitch = 0 // keep the follow-up aim on the chest; punch is pinned separately above
      gun.punchYaw = 0
      followUps.push(...dmg(g.step()))
    }
    // int(34 x 0.88376) = 30 for round 1; int(30 x 0.88376) = 26 per follow-up. The glock
    // FireRemaining pair (18 / 0.9) would read 15 / 21; dropping the round-1 branch reads 26.
    expect(round1).toEqual([30])
    expect(followUps).toEqual([26, 26])
  })
})
