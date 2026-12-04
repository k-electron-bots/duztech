import { describe, expect, it } from 'vitest'
import { Game, type GameEvent, type Player, type PlayerInput } from '../src/game'
import {
  type FireInput,
  currentSpread,
  newGun,
  secondaryAttack,
  startReload,
  tickGun,
  tryBurstFollowUp,
  tryFire,
} from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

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
  it('pins the numbers: 3 rounds 1 tick (10 ms) apart, 0.3 s toggle gate, 0.5 s burst gate, 0.15 s semi cycle', () => {
    const w = weapon('glock18')
    expect(w.burst).toEqual({ rounds: 3, spacingTicks: 1, gateTicks: 50, toggleTicks: 30 })
    expect(w.cycleTicks).toBeUndefined()
    expect(Math.round((60 / w.rpm) * 100)).toBe(15)
  })

  it('attack2 toggles burst on and off, with a 0.3 s gate between toggles', () => {
    const g = newGun('glock18')
    expect(g.burstMode).toBe(false)
    secondaryAttack(g, 100)
    expect(g.burstMode).toBe(true)
    secondaryAttack(g, 129) // inside the gate
    expect(g.burstMode).toBe(true)
    secondaryAttack(g, 130)
    expect(g.burstMode).toBe(false)
    secondaryAttack(g, 160)
    expect(g.burstMode).toBe(true)
  })

  it('other pistols are untouched: the USP toggles its silencer, not burst', () => {
    const g = newGun('usp')
    secondaryAttack(g, 0)
    expect(g.burstMode).toBe(false)
    expect(g.silenced).toBe(true)
  })
})

describe('glock burst mode: firing', () => {
  it('one press in burst mode fires exactly 3 rounds on consecutive ticks (within 30 ms)', () => {
    const s = shotTicks(true, [10])
    expect(s).toEqual([10, 11, 12])
    expect((s[2] as number) - (s[0] as number)).toBeLessThanOrEqual(3)
  })

  it('semi mode: one press fires 1 shot, next press is blocked until +0.15 s (rig bracket 0.10-0.17 s, [R] source value)', () => {
    expect(shotTicks(false, [10, 24])).toEqual([10]) // +14 ticks blocked
    expect(shotTicks(false, [10, 25])).toEqual([10, 25]) // +15 ticks fires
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

  it('burst refires at 0.5 s tap spacing, every tap a full burst (rig: 5/5)', () => {
    const taps = [100, 150, 200, 250, 300]
    const s = shotTicks(true, taps, 400)
    expect(s).toEqual(taps.flatMap((t) => [t, t + 1, t + 2]))
  })

  it('a press during a burst or inside the 0.5 s gate does not start another burst (rig: blocked at 0.21 and 0.43 s, fired at 0.52 s)', () => {
    expect(shotTicks(true, [10, 11, 12, 31, 53]).length).toBe(3)
    expect(shotTicks(true, [10, 62])).toEqual([10, 11, 12, 62, 63, 64])
  })

  it('the burst gate runs from the press, not from the last round (follow-ups do not reset it)', () => {
    const g = newGun('glock18')
    secondaryAttack(g, 0)
    tryFire(g, input(100, true))
    expect(g.nextFireTick).toBe(150)
    tryBurstFollowUp(g, input(101, false))
    tryBurstFollowUp(g, input(102, false))
    expect(g.nextFireTick).toBe(150)
    expect(tryFire(g, input(149, true))).toBeNull()
    expect(tryFire(g, input(150, true))).not.toBeNull()
  })

  it('every burst round is a full shot: shot counter, last-shot tick and the accuracy decay all advance', () => {
    const g = newGun('glock18')
    secondaryAttack(g, 0)
    const init = g.acc
    tryFire(g, input(100, true))
    tryBurstFollowUp(g, input(101, false))
    tryBurstFollowUp(g, input(102, false))
    expect(g.shots).toBe(3)
    expect(g.lastShotTick).toBe(102)
    // acc -= (0.325 - dt) x 0.275 per shot after the first, dt = 0.01 s between burst rounds
    expect(g.acc).toBeCloseTo(init - 2 * (0.325 - 0.01) * 0.275, 9)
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
    secondaryAttack(g, 30)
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
