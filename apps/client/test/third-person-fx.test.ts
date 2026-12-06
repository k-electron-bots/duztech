import { describe, expect, it } from 'vitest'
import { MUZZLE_FLASH_MS } from '../src/shot-fx'
import { MAX_TP_SHELLS, muzzleWorld, ThirdPersonFx } from '../src/third-person-fx'

// Issue #53 slice 4: muzzle flash and brass for OTHER players' shots, driven by the server 'shot'
// event plus the shooter's snapshot weapon/pos/yaw. [R] flash intensities and brass schedule come
// from the same seams as the own-shot feedback; look and velocities are [U].

const feet: [number, number, number] = [100, 200, 64]

describe('muzzleWorld', () => {
  it('yaw 0: the muzzle sits at the avatar gun tip, local (35, -8, 44) over the feet', () => {
    expect(muzzleWorld(feet, 0)).toEqual([135, 192, 108])
  })
  it('yaw 90 rotates the local offset about z like the avatar group does', () => {
    const [x, y, z] = muzzleWorld(feet, 90)
    expect(x).toBeCloseTo(108)
    expect(y).toBeCloseTo(235)
    expect(z).toBe(108)
  })
})

describe('third-person muzzle flash', () => {
  it('an M4A1 shot flashes with the [R] BRIGHT intensity size and lives only MUZZLE_FLASH_MS', () => {
    const fx = new ThirdPersonFx(() => 0.5)
    fx.onShot(1000, 'm4a1', false, feet, 0)
    expect(fx.activeFlashes()).toEqual([
      { pos: [135, 192, 108], size: 12, until: 1000 + MUZZLE_FLASH_MS },
    ])
    fx.onTick(1000 + MUZZLE_FLASH_MS - 1, 16)
    expect(fx.activeFlashes().length).toBe(1)
    fx.onTick(1000 + MUZZLE_FLASH_MS, 16) // dead exactly at the boundary
    expect(fx.activeFlashes().length).toBe(0)
  })
  it('a silenced shot and the knife flash nothing', () => {
    const fx = new ThirdPersonFx(() => 0.5)
    fx.onShot(0, 'm4a1', true, feet, 0)
    fx.onShot(0, 'knife', false, feet, 0)
    expect(fx.activeFlashes().length).toBe(0)
  })
})

describe('third-person brass', () => {
  it('a USP shot ejects at the shot, tossed right of the shooter and up, floor at the feet', () => {
    const fx = new ThirdPersonFx(() => 0.5) // zero jitter
    fx.onShot(0, 'usp', false, feet, 0)
    fx.onTick(0, 0)
    expect(fx.shells.length).toBe(1)
    const sh = fx.shells[0] as (typeof fx.shells)[number]
    expect(sh.floor).toBeCloseTo(64 + 0.75)
    // yaw 0: facing +x, right is -y.
    expect(sh.shell.vel[0]).toBeCloseTo(0)
    expect(sh.shell.vel[1]).toBeCloseTo(-90)
    expect(sh.shell.vel[2]).toBeCloseTo(70)
  })
  it('the toss follows the shooter yaw: right of facing at 90 and 180 degrees', () => {
    for (const [yaw, ex, ey] of [
      [90, 90, 0],
      [180, 0, 90],
    ] as const) {
      const fx = new ThirdPersonFx(() => 0.5)
      fx.onShot(0, 'usp', false, feet, yaw)
      fx.onTick(0, 0)
      const sh = fx.shells[0] as (typeof fx.shells)[number]
      expect(sh.shell.vel[0]).toBeCloseTo(ex)
      expect(sh.shell.vel[1]).toBeCloseTo(ey)
      expect(sh.shell.vel[2]).toBeCloseTo(70)
    }
  })
  it('a pending casing releases exactly once, on its due tick only', () => {
    const fx = new ThirdPersonFx(() => 0.5)
    fx.onShot(0, 'awp', false, feet, 0)
    fx.onTick(549, 16)
    fx.onTick(560, 16) // due: one casing
    expect(fx.shells.length).toBe(1)
    fx.onTick(580, 16)
    fx.onTick(600, 16)
    expect(fx.shells.length).toBe(1) // later ticks do not spawn it again
  })
  it('a silenced gun still ejects brass; the knife does not', () => {
    const fx = new ThirdPersonFx(() => 0.5)
    fx.onShot(0, 'm4a1', true, feet, 0)
    fx.onShot(0, 'knife', false, feet, 0)
    fx.onTick(0, 0)
    expect(fx.shells.length).toBe(1)
  })
  it('AWP brass waits out the bolt cycle: nothing before 550 ms, one casing after', () => {
    const fx = new ThirdPersonFx(() => 0.5)
    fx.onShot(1000, 'awp', false, feet, 0)
    fx.onTick(1549, 16)
    expect(fx.shells.length).toBe(0)
    fx.onTick(1551, 16)
    expect(fx.shells.length).toBe(1)
  })
  it('casings fall with gravity and die with their fade', () => {
    const fx = new ThirdPersonFx(() => 0.5)
    fx.onShot(0, 'usp', false, feet, 0)
    fx.onTick(0, 0)
    const z0 = (fx.shells[0] as (typeof fx.shells)[number]).shell.pos[2]
    fx.onTick(100, 100)
    const z1 = (fx.shells[0] as (typeof fx.shells)[number]).shell.pos[2]
    expect(z1).toBeLessThan(z0 + 7) // gravity dragged the toss below a free rise
    fx.onTick(1700, 1600) // casings age by frame dt: 100 + 1600 ms > 1.5 s life
    expect(fx.shells.length).toBe(0)
  })
})

describe('third-person brass cap (visual bound for slow devices)', () => {
  const fire = (n: number): ThirdPersonFx => {
    const fx = new ThirdPersonFx(() => 0.5)
    let t = 0
    for (let i = 0; i < n; i++) {
      // distinct x per shot (muzzle is +35 ahead of the feet at yaw 0) so each casing is identifiable
      fx.onShot(t, 'm4a1', false, [i, 0, 64], 0)
      t += 400 // past the eject delay; 1 ms ticks keep every casing far inside its 1.5 s life
      fx.onTick(t, 1)
    }
    return fx
  }
  it('keeps every casing of a 6v6 worst-case fight (100 live within their life)', () => {
    expect(fire(100).shells.length).toBe(100)
  })
  it('holds at most MAX_TP_SHELLS casings; the survivors are exactly the newest ones', () => {
    const fx = fire(MAX_TP_SHELLS + 30)
    const xs = fx.shells.map((s) => s.shell.pos[0] as number).sort((a, b) => a - b)
    expect(xs).toEqual(Array.from({ length: MAX_TP_SHELLS }, (_, k) => 35 + 30 + k))
  })
})
