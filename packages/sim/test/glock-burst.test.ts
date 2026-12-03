import { describe, expect, it } from 'vitest'
import { Game, type GameEvent, type Player, emptyInput } from '../src/game'
import {
  type FireInput,
  newGun,
  secondaryAttack,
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
  it('pins the reference numbers: 3 rounds, 1 tick (10 ms) apart, 0.3 s toggle gate, 0.2 s semi cycle', () => {
    const w = weapon('glock18')
    expect(w.burst).toMatchObject({ rounds: 3, spacingTicks: 1, toggleTicks: 30 })
    expect(w.cycleTicks).toBe(20)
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

  it('semi mode: one press fires 1 shot, next press is blocked until +0.2 s', () => {
    expect(shotTicks(false, [10, 29])).toEqual([10]) // +19 ticks blocked
    expect(shotTicks(false, [10, 30])).toEqual([10, 30]) // +20 ticks fires
  })

  it('semi cycle matches the rig frames 300/320/340/360', () => {
    expect(shotTicks(false, [300, 320, 340, 360], 400)).toEqual([300, 320, 340, 360])
    expect(shotTicks(false, [300, 310, 320, 330, 340, 350, 360], 400)).toEqual([300, 320, 340, 360])
  })

  it('burst refires at 0.5 s tap spacing, every tap a full burst (rig: 5/5)', () => {
    const taps = [100, 150, 200, 250, 300]
    const s = shotTicks(true, taps, 400)
    expect(s).toEqual(taps.flatMap((t) => [t, t + 1, t + 2]))
  })

  it('a press during a burst or inside the 0.5 s gate does not start another burst', () => {
    expect(shotTicks(true, [10, 11, 12, 30]).length).toBe(3)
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
  const press = (a: Player, over: Partial<ReturnType<typeof emptyInput>>) => {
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
