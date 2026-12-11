import { describe, expect, it } from 'vitest'
import { chainBaseDamages } from '../src/damage'
import { Game, type GameEvent, type Player, type PlayerInput } from '../src/game'
import {
  BURST_FOLLOWUP_DAMAGE,
  BURST_FOLLOWUP_RANGEMOD,
  burstFollowUpDamage,
  currentSpread,
  deployGun,
  type FireInput,
  newGun,
  secondaryAttack,
  startReload,
  tickGun,
  tryBurstFollowUp,
  tryFire,
} from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { bulletSpread, Rng } from '../src/rng'
import { weapon } from '../src/weapons'
import { requireValue } from './support/require-value'

// Differential acceptance for issue #22 (reference-measured, desktop only):
// toggle burst, single press -> 3 shots within 30 ms; semi single press -> 1 shot, next blocked until +0.2 s.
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

/** Shots (tick list) when the trigger is pressed on each of `presses` ticks, simulating `until` ticks. */
function shotTicks(burst: boolean, presses: number[], until = 400, ammo?: number): number[] {
  const g = newGun('glock18')
  if (ammo !== undefined) g.ammo = ammo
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

describe('glock burst mode: toggle', () => {
  it('pins the numbers: 3 rounds 1 tick (10 ms) apart, 0.3 s toggle gate, 0.51 s burst gate, 16-frame semi cycle (oracle tap-pairs)', () => {
    const w = weapon('glock18')
    expect(w.burst).toEqual({ rounds: 3, spacingTicks: 1, gateTicks: 51, toggleTicks: 31 })
    // Oracle 12-04 tap-pairs (#364): weapons-pair-glock semi gate 16, weapons-burst-glock burst
    // gate 51 - both one frame past the float64 floor, the float32 countdown shift class.
    expect(w.cycleTicks).toBe(16)
    expect(Math.round((60 / w.rpm) * 100)).toBe(15) // rpm kept for display; cycleTicks wins
  })

  it('attack2 toggles burst on and off, with a 0.3 s gate between toggles', () => {
    const g = newGun('glock18')
    expect(g.burstMode).toBe(false)
    secondaryAttack(g, 100)
    expect(g.burstMode).toBe(true)
    // 0.3f float32 crosses at 31 (wpn_glock18.cpp:111, fire-countdown.test.ts): +30 still gated, +31 toggles.
    secondaryAttack(g, 129) // inside the gate
    expect(g.burstMode).toBe(true)
    secondaryAttack(g, 130) // +30: the float32 countdown has not crossed yet
    expect(g.burstMode).toBe(true)
    secondaryAttack(g, 131) // +31: crossed
    expect(g.burstMode).toBe(false)
    secondaryAttack(g, 162)
    expect(g.burstMode).toBe(true)
  })

  it('other pistols are untouched: the USP toggles its silencer, not burst', () => {
    const g = newGun('usp')
    secondaryAttack(g, 0)
    expect(g.burstMode).toBe(false)
    expect(g.silenced).toBe(true)
  })
})

describe('glock burst mode: toggle during reload (judge 12-10 re-scope; ruling (a) reversed)', () => {
  // The engine gate is the CALLER: CBasePlayer::ItemPostFrame returns early while m_flNextAttack > 0
  // (player.cpp:7453-7457 [R] @1f16a7f), so the weapon's secondary branch (weapons.cpp:1060-1068, no
  // reload check) never runs during the reload countdown; the branch is LEVEL-triggered on
  // pev->button, so a button HELD at the completion frame toggles then (rig s7-l1 row 1104) and a
  // press released before completion is lost (the 8 clip-cell class). tickGun clears reloadDoneTick
  // before the fire logic at the completion tick, so the sim's reloadDoneTick term blocks until the
  // completion frame - the caller's timing. The shield carve-out (player.cpp:7445-7449) is exempt
  // per Karim's shield exemption.
  it('the toggle is GATED while the reload countdown is positive', () => {
    const g = newGun('glock18')
    g.ammo = 5
    expect(startReload(g, 10)).toBe(true)
    secondaryAttack(g, 11) // mid-reload: the caller-level m_flNextAttack > 0 early return
    expect(g.burstMode).toBe(false)
  })
  it('the reload still completes on schedule after a gated press', () => {
    const g = newGun('glock18')
    g.ammo = 5
    startReload(g, 10)
    secondaryAttack(g, 11)
    const done = g.reloadDoneTick
    for (let t = 11; t <= done; t++) tickGun(g, t)
    expect(g.reloadDoneTick).toBe(0)
    expect(g.ammo).toBe(20)
    expect(g.burstMode).toBe(false) // the gated press was dropped and the button is not held
  })

  // Game-path pins for the level-trigger (game.ts invokes secondaryAttack while IN_ATTACK2 is held).
  const mkGame = () => {
    const g = new Game(loadArena(), 7)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    g.addPlayer(2, 'b', 'CT')
    g.step()
    a.guns[2] = newGun('glock18')
    a.slot = 2
    const gun = requireValue(a.guns[2], 'a.guns[2]')
    gun.ammo = 5 // a full mag refuses the reload (startReload, w.mag check)
    deployGun(gun, g.tick)
    for (let i = 0; i < 90; i++) g.step() // deploy over
    return { g, a, gun }
  }

  it('a HELD attack2 fires the toggle at the reload-completion frame (rig s7-l1 row 1104)', () => {
    const { g, a, gun } = mkGame()
    a.input = { ...a.input, reload: true }
    g.step() // reload starts
    a.input = { ...a.input, reload: false, scope: true } // pressed mid-reload, HELD
    const done = gun.reloadDoneTick
    expect(done).toBeGreaterThan(g.tick + 50)
    let toggledAt = -1
    while (g.tick <= done) {
      g.step()
      if (toggledAt < 0 && gun.burstMode) toggledAt = g.tick
    }
    expect(toggledAt, 'the held button toggles at the completion frame, not before').toBe(done)
  })

  it('a press RELEASED before completion is lost (the 8 clip-cell class)', () => {
    const { g, a, gun } = mkGame()
    a.input = { ...a.input, reload: true }
    g.step()
    a.input = { ...a.input, reload: false, scope: true }
    const done = gun.reloadDoneTick
    for (let i = 0; i < 3; i++) g.step() // held for 3 frames, still mid-reload
    a.input = { ...a.input, scope: false } // released well before completion
    while (g.tick <= done + 5) g.step()
    expect(gun.burstMode, 'no toggle: the engine re-checks the held button, finds it up').toBe(
      false,
    )
  })

  it('a HELD attack2 re-toggles at the 0.3 s cooldown cadence (level-triggered branch)', () => {
    const { g, a, gun } = mkGame()
    a.input = { ...a.input, reload: true }
    g.step()
    a.input = { ...a.input, reload: false, scope: true }
    const done = gun.reloadDoneTick
    const flips: number[] = []
    let prev = gun.burstMode
    while (g.tick <= done + 65) {
      g.step()
      if (gun.burstMode !== prev) {
        flips.push(g.tick)
        prev = gun.burstMode
      }
    }
    // toggleTicks 31: the 0.3f float32 countdown crosses at +31 (wpn_glock18.cpp:111, fire-countdown.test.ts).
    expect(flips).toEqual([done, done + 31, done + 62])
  })
})

describe('glock burst mode: firing', () => {
  it('one press in burst mode fires exactly 3 rounds on consecutive ticks (within 30 ms)', () => {
    const s = shotTicks(true, [10])
    expect(s).toEqual([10, 11, 12])
    expect((s[2] as number) - (s[0] as number)).toBeLessThanOrEqual(3)
  })

  it('semi mode: one press fires 1 shot, next press is blocked until +0.16 s (oracle tap-pair weapons-pair-glock)', () => {
    expect(shotTicks(false, [10, 24])).toEqual([10]) // +14 ticks blocked
    expect(shotTicks(false, [10, 25])).toEqual([10]) // +15 ticks blocked (tap-pair: +15 refused)
    expect(shotTicks(false, [10, 26])).toEqual([10, 26]) // +16 ticks fires (tap-pair: +16 fires)
  })

  it('semi mode fires on the press edge only: holding the trigger does not auto-refire', () => {
    const g = newGun('glock18')
    let n = 0
    for (let t = 1; t <= 200; t++) {
      tickGun(g, t)
      if (tryFire(g, { ...input(t, false), trigger: true, triggerEdge: t === 1 })) n++
    }
    expect(n).toBe(1)
  })

  it('the recorded 17-tick captures are not blocked by the semi cycle (8 of 8 fire)', () => {
    const presses = Array.from({ length: 8 }, (_, n) => 275 + n * 17)
    expect(shotTicks(false, presses, 500)).toEqual(presses)
  })

  it('burst refires at 0.51 s tap spacing, every tap a full burst (oracle tap-pair: +50 refused, +51 fires)', () => {
    expect(shotTicks(true, [100, 150]).length).toBe(3) // +50: refused
    const taps = [100, 151, 202, 253, 304]
    const s = shotTicks(true, taps, 400)
    expect(s).toEqual(taps.flatMap((t) => [t, t + 1, t + 2]))
  })

  it('a press during a burst or inside the 0.5 s gate does not start another burst (rig: blocked at 0.21 and 0.43 s, fired at 0.52 s)', () => {
    expect(shotTicks(true, [10, 11, 12, 31, 53]).length).toBe(3)
    expect(shotTicks(true, [10, 60]).length).toBe(3) // +50: inside the 51-frame gate
    expect(shotTicks(true, [10, 61])).toEqual([10, 11, 12, 61, 62, 63]) // +51 fires
    expect(shotTicks(true, [10, 62])).toEqual([10, 11, 12, 62, 63, 64])
  })

  it('held-fire port (judge 12-09): a tap released before the gate opens fires nothing at gate-open; a held press fires on the first eligible frame', () => {
    // (ii) The tap's edge is consumed at the closed gate and no button-up frame can fire:
    // ItemPostFrame's primary branch reads the HELD mask (weapons.cpp:1074 [R]).
    const tap = newGun('glock18')
    secondaryAttack(tap, 0)
    const tapShots: number[] = []
    for (let t = 1; t <= 200; t++) {
      tickGun(tap, t)
      const follow = tryBurstFollowUp(tap, input(t, false))
      if (follow) {
        tapShots.push(t)
        continue
      }
      if (tryFire(tap, input(t, t === 10 || t === 30))) tapShots.push(t)
    }
    expect(tapShots).toEqual([10, 11, 12]) // the tap at +20 stays dead after the gate opens at 61
    // (iii) A press held through the gate fires on the first eligible frame, no fresh edge needed
    // (weapons.cpp:1074-1099, wpn_glock18.cpp:114-175 [R]).
    const held = newGun('glock18')
    secondaryAttack(held, 0)
    const heldShots: number[] = []
    for (let t = 1; t <= 200; t++) {
      tickGun(held, t)
      const follow = tryBurstFollowUp(held, input(t, false))
      if (follow) {
        heldShots.push(t)
        continue
      }
      // trigger down at 10 and 30-70; a press EDGE only at 10 and 30, as the duel stream produces.
      const down = t === 10 || (t >= 30 && t <= 70)
      const i = { ...input(t, down), triggerEdge: t === 10 || t === 30 }
      if (tryFire(held, i)) heldShots.push(t)
    }
    expect(heldShots).toEqual([10, 11, 12, 61, 62, 63])
  })

  it('the burst gate runs from the press, not from the last round (follow-ups do not reset it)', () => {
    const g = newGun('glock18')
    secondaryAttack(g, 0)
    tryFire(g, input(100, true))
    expect(g.nextFireTick).toBe(151)
    tickGun(g, 101)
    tryBurstFollowUp(g, input(101, false))
    tickGun(g, 102)
    tryBurstFollowUp(g, input(102, false))
    expect(g.nextFireTick).toBe(151)
    // The countdown only advances on real frames (player.cpp:5496-5497 [R]): run the skipped
    // frames through tickGun before the gate probes. Assertions unchanged (judge 12-09).
    for (let t = 103; t <= 149; t++) tickGun(g, t)
    expect(tryFire(g, input(149, true))).toBeNull()
    tickGun(g, 150)
    expect(tryFire(g, input(150, true))).toBeNull()
    tickGun(g, 151)
    expect(tryFire(g, input(151, true))).not.toBeNull()
  })

  it('a burst counts nothing into the shots counter and only round 1 touches accuracy (source: wpn_glock18.cpp:161-172, FireRemaining)', () => {
    const g = newGun('glock18')
    secondaryAttack(g, 0)
    const init = g.acc
    tryFire(g, input(100, true))
    tryBurstFollowUp(g, input(101, false))
    tryBurstFollowUp(g, input(102, false))
    // Superseded: the old rig #107 pin read the per-burst counter (m_iGlock18ShotsFired 1..3).
    expect(g.shots).toBe(0)
    expect(g.lastShotTick).toBe(102)
    // FireRemaining never touches m_flAccuracy / m_flLastFire: rounds 2-3 leave acc alone
    expect(g.acc).toBe(init)
  })

  it('a reload is refused while the burst gate holds (source: the reload branch sits behind the attack cycle, #90 r3); the burst finishes', () => {
    const g = newGun('glock18')
    secondaryAttack(g, 0)
    tryFire(g, input(100, true))
    expect(g.burstLeft).toBe(2)
    expect(startReload(g, 100)).toBe(false)
    expect(tryBurstFollowUp(g, input(101, false))).not.toBeNull()
    expect(tryBurstFollowUp(g, input(102, false))).not.toBeNull()
    expect(g.burstLeft).toBe(0)
    expect(g.ammo).toBe(17)
  })

  it('burst rounds each use a round of ammo and stop when the magazine runs out', () => {
    const g = newGun('glock18')
    secondaryAttack(g, 0)
    const before = g.ammo
    tryFire(g, input(10, true))
    tryBurstFollowUp(g, input(11, false))
    tryBurstFollowUp(g, input(12, false))
    expect(g.ammo).toBe(before - 3)
    expect(shotTicks(true, [10], 100, 2)).toEqual([10, 11]) // only 2 rounds in the mag
  })

  it('toggling back to semi gives single shots again', () => {
    const g = newGun('glock18')
    secondaryAttack(g, 0)
    secondaryAttack(g, 31) // the 0.3f toggle gate crosses at +31
    expect(g.burstMode).toBe(false)
    expect(tryFire(g, input(100, true))).not.toBeNull()
    expect(g.burstLeft).toBe(0)
    expect(tryBurstFollowUp(g, input(101, false))).toBeNull()
  })

  it('the toggle is not allowed in the middle of a burst', () => {
    const g = newGun('glock18')
    secondaryAttack(g, 0)
    tryFire(g, input(40, true))
    secondaryAttack(g, 41)
    expect(g.burstMode).toBe(true)
  })
})

describe('glock burst mode in the game loop', () => {
  function setup() {
    const g = new Game(loadArena(), 3)
    g.awaitingStart = false
    const a = g.addPlayer(1, 't1', 'T')
    g.addPlayer(2, 'c1', 'CT')
    g.startRound()
    while (g.phase === 'freeze') g.step()
    return { g, a }
  }
  const press = (a: Player, over: Partial<PlayerInput>) => {
    a.input = { ...a.input, ...over }
  }

  it('secondary press toggles burst, a primary press then emits 3 shot events on consecutive ticks', () => {
    const { g, a } = setup()
    const gun = a.guns[2]
    expect(a.slot).toBe(2)
    press(a, { scope: true })
    g.step()
    press(a, { scope: false })
    expect(gun?.burstMode).toBe(true)
    for (let i = 0; i < 40; i++) g.step() // past the 0.3 s gate and any switch delay
    const ticks: number[] = []
    press(a, { fire: true })
    for (let i = 0; i < 6; i++) {
      const ev: GameEvent[] = g.step()
      if (i === 0) press(a, { fire: false })
      for (const e of ev) if (e.t === 'shot') ticks.push(g.tick)
    }
    expect(ticks).toHaveLength(3)
    expect((ticks[2] as number) - (ticks[0] as number)).toBe(2)
  })

  it('a new round redeploys the held Glock: burst mode is cleared (deploy), a pending burst never carries', () => {
    const { g, a } = setup()
    const gun = a.guns[2]
    if (!gun) throw new Error('no gun')
    gun.burstMode = true
    gun.burstLeft = 2
    g.startRound()
    const kept = a.guns[2]
    expect(a.slot).toBe(2)
    expect(kept?.burstMode).toBe(false)
    expect(kept?.burstLeft).toBe(0)
  })

  it('a HOLSTERED Glock keeps its burst mode across a round, and the next deploy (switch back) clears it', () => {
    const { g, a } = setup()
    const gun = a.guns[2]
    if (!gun) throw new Error('no gun')
    gun.burstMode = true
    press(a, { slot: 3 })
    g.step()
    press(a, { slot: 0 })
    expect(a.slot).toBe(3)
    g.startRound()
    expect(a.slot).toBe(3)
    expect(a.guns[2]?.burstMode).toBe(true) // not deployed, not cleared
    press(a, { slot: 2 })
    while (g.phase === 'freeze') g.step()
    press(a, { slot: 2 })
    g.step()
    expect(a.slot).toBe(2)
    expect(a.guns[2]?.burstMode).toBe(false)
  })

  it('switching weapon mid-burst drops the remaining rounds', () => {
    const { g, a } = setup()
    const gun = a.guns[2]
    if (!gun) throw new Error('no gun')
    gun.burstMode = true
    gun.burstLeft = 2
    gun.burstNextTick = g.tick + 5
    press(a, { slot: 3 })
    g.step()
    expect(gun.burstLeft).toBe(0)
  })
})

describe('glock burst accuracy factors ([R] source-read k-table, wpn_glock18.cpp PrimaryAttack ~114-153)', () => {
  // Burst mode uses its own k-table: air 1.2 / move 0.185 / duck 0.095 / stand 0.3
  // (semi is air 1.0 / move 0.165 / duck 0.075 / stand 0.1). spread = k * (1 - acc).
  const g18 = () => {
    const g = newGun('glock18')
    g.acc = 0.9
    return g
  }
  const at = (speed2d: number, onGround: boolean, ducked: boolean) => ({
    speed2d,
    onGround,
    ducked,
  })

  it('semi k-table pins: stand 0.1, move 0.165, duck 0.075, air 1.0', () => {
    const g = g18()
    expect(currentSpread(weapon('glock18'), g, at(0, true, false))).toBeCloseTo(0.1 * 0.1, 6)
    expect(currentSpread(weapon('glock18'), g, at(1, true, false))).toBeCloseTo(0.165 * 0.1, 6)
    expect(currentSpread(weapon('glock18'), g, at(0, false, false))).toBeCloseTo(1.0 * 0.1, 6)
  })

  it('burst standing uses k 0.3, semi standing k 0.1', () => {
    const g = g18()
    expect(currentSpread(weapon('glock18'), g, at(0, true, false))).toBeCloseTo(0.1 * 0.1, 6)
    g.burstMode = true
    expect(currentSpread(weapon('glock18'), g, at(0, true, false))).toBeCloseTo(0.3 * 0.1, 6)
  })

  it('burst moving (any 2D velocity > 0) uses k 0.185', () => {
    const g = g18()
    g.burstMode = true
    expect(currentSpread(weapon('glock18'), g, at(1, true, false))).toBeCloseTo(0.185 * 0.1, 6)
  })

  it('burst ducked uses k 0.095', () => {
    const g = g18()
    g.burstMode = true
    expect(currentSpread(weapon('glock18'), g, at(0, true, true))).toBeCloseTo(0.095 * 0.1, 6)
  })

  it('burst airborne uses k 1.2', () => {
    const g = g18()
    g.burstMode = true
    expect(currentSpread(weapon('glock18'), g, at(0, false, false))).toBeCloseTo(1.2 * 0.1, 6)
  })
})

// Issue #107 (builder rig 2026-12-03, rows 1.17): rounds 2-3 go through FireRemaining,
// NOT GLOCK18Fire. Rig-verified: flat spread 0.05 (the burst k-table on follow-ups is
// refuted), NO m_flAccuracy / m_flLastFire touch, 10 ms cadence. GLOCK18Fire (round 1)
// sets nextSecondaryAttack to the 0.5 s cycle, so a burst toggle within 0.5 s of a burst
// round is eaten. Follow-up damage (builder amendment): 18 x 0.9^(d/500) - the deployed
// binary keeps the source's 0.9 falloff with base 18, not 25; rig-verified 145-392u
// (17.0@145, 17.0@187, 16.0@333, 16.0@392), [R] beyond.
describe('burst follow-up rounds (FireRemaining path, #107)', () => {
  const burstGun = () => {
    const g = newGun('glock18')
    secondaryAttack(g, 0)
    tickGun(g, 31)
    expect(tryFire(g, input(31, true))).not.toBeNull() // round 1 (GLOCK18Fire)
    return g
  }

  it('follow-ups do not touch accuracy or lastFire', () => {
    const g = burstGun()
    g.acc = 0.77
    g.lastFire = 12.3
    tickGun(g, 32)
    expect(tryBurstFollowUp(g, input(32, false))).not.toBeNull()
    expect(g.acc).toBe(0.77)
    expect(g.lastFire).toBe(12.3)
  })

  it('follow-up spread is flat 0.05, not the burst k-table', () => {
    const g = burstGun()
    g.acc = 0.6 // burst kStand 0.3 * (1 - 0.6) = 0.12 if the k-table applied
    expect(currentSpread(weapon('glock18'), g, input(32, false))).toBeCloseTo(0.12, 9)
    tickGun(g, 32)
    const rays = tryBurstFollowUp(g, input(32, false))
    if (!rays) throw new Error('no follow-up rays')
    // exact pin: the ray is forward + (right*sx + up*sy) * 0.05, normalized, seed 0
    const [sx, sy] = bulletSpread(0)
    const f = [1, 0, 0]
    const r = [0, -1, 0] // rightOf(0)
    const u = [0, 0, 1] // upOf(0, 0)
    const raw = [
      f[0] + (r[0] * sx + u[0] * sy) * 0.05,
      f[1] + (r[1] * sx + u[1] * sy) * 0.05,
      f[2] + (r[2] * sx + u[2] * sy) * 0.05,
    ]
    const len = Math.hypot(raw[0], raw[1], raw[2])
    expect(rays[0][0]).toBeCloseTo(raw[0] / len, 9)
    expect(rays[0][1]).toBeCloseTo(raw[1] / len, 9)
    expect(rays[0][2]).toBeCloseTo(raw[2] / len, 9)
  })

  it('a burst toggle within 0.5 s of round 1 is eaten (boundary 0.5 s source-read [R]; the rig only observed the eat at +0.1 s)', () => {
    const g = burstGun()
    tickGun(g, 32)
    tryBurstFollowUp(g, input(32, false))
    tickGun(g, 33)
    tryBurstFollowUp(g, input(33, false))
    expect(g.burstLeft).toBe(0)
    expect(g.burstMode).toBe(true)
    secondaryAttack(g, 31 + 30) // +0.30 s: inside the 0.5 s cycle -> eaten
    expect(g.burstMode).toBe(true)
    secondaryAttack(g, 31 + 45) // +0.45 s: still eaten (kills a gateTicks-40 mutant)
    expect(g.burstMode).toBe(true)
    secondaryAttack(g, 31 + 50) // +0.50 s: still eaten - the oracle tap-pair puts the gate at 51 (weapons-burst-glock)
    expect(g.burstMode).toBe(true)
    secondaryAttack(g, 31 + 51) // +0.51 s: the gate tick itself -> toggles off
    expect(g.burstMode).toBe(false)
  })

  it('follow-up damage is 25 x 0.9^(d/500) (FireRemaining, source) at the logged distances', () => {
    // Raw damage logged by the committed fixtures: glock-core ladder-128-burst 24 at 119.2 u; duel f10-s12345 t=210.77/.78 22 at 559.727 u.
    // The old base-18 fit (17.0@145 ... 16.0@392) is STALE; see the PR body and the ledger row.
    expect(BURST_FOLLOWUP_DAMAGE).toBe(25)
    expect(BURST_FOLLOWUP_RANGEMOD).toBe(0.9)
    expect(burstFollowUpDamage(119.2)).toBe(24)
    expect(burstFollowUpDamage(559.72729)).toBe(22)
    expect(burstFollowUpDamage(559.72485)).toBe(22)
    expect(burstFollowUpDamage(0)).toBe(25)
  })
})

// #113 r1: the follow-up damage model must be pinned through the real game loop - three
// game.ts mutants survived the unit pins (dropping the burstFollowUp branch, dropping the
// rangeMod 1 override, dropping the flag at the resolveShot call).
describe('burst follow-up damage through the real game loop (#107 r1)', () => {
  const FLOOR = -64
  // Proven clear-LOS ray: attacker (-2200,-300,-64) toward (-2501.5,-748,-64) (540u).
  const AT: [number, number, number] = [-2200, -300, FLOOR]
  const U = [-301.5 / 540, -448 / 540]

  /** Damage per hit plus the traveled distance (gun position to hit point) the falloff used. */
  function burstShots(dist: number): { dmg: number; hd: number }[] {
    const g = new Game(loadArena(), 3)
    g.awaitingStart = false
    const a = g.addPlayer(1, 't1', 'T')
    const b = g.addPlayer(2, 'c1', 'CT')
    g.startRound()
    while (g.phase === 'freeze') g.step()
    a.move.pos = [...AT]
    b.move.pos = [AT[0] + U[0] * dist, AT[1] + U[1] * dist, FLOOR]
    a.health = 100000
    b.health = 100000
    b.armor = 0 // CTs spawn with kevlar; the rig numbers are unarmored chest/arm x1.0
    b.helmet = false
    const gun = a.guns[2]
    if (!gun) throw new Error('no glock')
    gun.burstMode = true
    for (let i = 0; i < 40; i++) g.step() // settle; deploy long past
    b.move.vel = [0, 0, 0]
    const e = g.eyePos(a)
    const dx = b.move.pos[0] - e[0]
    const dy = b.move.pos[1] - e[1]
    const dz = b.move.pos[2] + 57 - e[2] // high chest: the fixed seed-0 follow-up draw lands low at 333u (calibrated 12-05: chest z 47..57.76; aim window probed 57..61)
    a.input = {
      ...a.input,
      fire: true,
      firePresses: 1,
      cmd: {
        ...a.input.cmd,
        yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
        pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
      },
    }
    const out: { dmg: number; hd: number }[] = []
    for (let i = 0; i < 6; i++) {
      const ev = g.step()
      if (i === 0) a.input = { ...a.input, fire: false, firePresses: 0 }
      // The shot event follows its hit events in the step's list; the first ray's end is the hit point.
      const shot = ev.find((x) => x.t === 'shot')
      const hd =
        shot?.t === 'shot'
          ? Math.hypot(
              shot.ends[0][0] - shot.from[0],
              shot.ends[0][1] - shot.from[1],
              shot.ends[0][2] - shot.from[2],
            )
          : 0
      for (const evt of ev) if (evt.t === 'hit') out.push({ dmg: evt.dmg, hd })
    }
    return out
  }

  // STALE BASIS (judge, Dec 7): the old 145/260/333 pins (22/17/17, 21/17/17, 20/16/16) used an origin-to-origin distance and a base-18
  // follow-up fit. The source falloff uses the distance to the hit point (flCurrentDistance = tr.flFraction * flDistance) and FireRemaining
  // fires base 25 with range modifier 0.9. Values below come from that formula at the stated hit distances (printed by the loop), and no
  // value sits on a floor edge (distance margins in the comments).
  const falloff = (base: number, rm: number, hd: number): number =>
    Math.floor(base * rm ** (hd / 500))

  for (const [dist, hit1, follow] of [
    [145, 23, 24], // hit distance ~136.9 / 136.4: 23.10 and 24.30 before the floor
    [260, 21, 23], // ~251.5 / 250.9: 21.65 and 23.38
    [333, 20, 23], // ~321.7 / 320.3: 20.83 and 23.00 (round 3 at 320.28 is 23.0013: the nearest edge, kept as the formula value)
  ] as [number, number, number][]) {
    it(`victim at ~${dist}u: round 1 = 25 x 0.75^(hd/500) = ${hit1}, rounds 2/3 = 25 x 0.9^(hd/500) = ${follow}, on the hit-point distance`, () => {
      const shots = burstShots(dist)
      expect(shots.map((x) => x.dmg)).toEqual([hit1, follow, follow])
      expect(shots[0]?.dmg).toBe(falloff(25, 0.75, shots[0]?.hd as number))
      expect(shots[1]?.dmg).toBe(falloff(25, 0.9, shots[1]?.hd as number))
      // The hit point is nearer than the victim origin (the ray ends on the body, not at the origin).
      expect(shots[0]?.hd).toBeLessThan(dist)
    })
  }

  it('two-body chain with base 25: [24, 17] at 145/200 (SIM-DERIVED pin, not rig)', () => {
    // The glock itself never penetrates (pen 1), so this pins the follow-up constants THROUGH
    // the 1.119 chain arithmetic: floor(25 x 0.9^(145/500)) = 24 to A, then
    // floor(floor(24 x 0.75) x 0.9^(seg/500)) = 17 to B behind him (seg from A's exit).
    // Not rig-measured - it documents how the amendment model composes with body penetration.
    expect(
      chainBaseDamages(BURST_FOLLOWUP_DAMAGE, BURST_FOLLOWUP_RANGEMOD, [
        { od: 145, dist: 145, exit: 165 },
        { od: 200, dist: 200, exit: 220 },
      ]),
    ).toEqual([24, 17])
  })
})
