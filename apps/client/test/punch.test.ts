import { newGun, Rng, tickGun, tryFire } from '@duztech/sim'
import { describe, expect, it } from 'vitest'
import {
  applyCameraRoll,
  applyViewPunch,
  cameraRollRadians,
  decayViewPunch,
  punchFromSnap,
  updateViewCamera,
} from '../src/punch'

// Reference values are the recorded harness numbers (m4stand and USP replays in
// packages/sim/test, docs/specs/003). They are quoted, not recomputed from client math.
const shoot = (id: string, tick: number, g = newGun(id), ducked = true) => {
  tryFire(g, {
    tick,
    seed: 0,
    speed2d: 0,
    onGround: true,
    ducked,
    yaw: 0,
    pitch: 0,
    trigger: true,
    triggerEdge: true,
    rng: new Rng(1),
  })
  return g
}

describe('applyViewPunch', () => {
  it('USP: one shot kicks the camera 2.000 up and 0 sideways (recorded ducked sample)', () => {
    const g = shoot('usp', 300)
    const v = applyViewPunch(10, 5, { pitch: g.punchPitch, yaw: g.punchYaw })
    expect(v.pitch).toBeCloseTo(5 - 2, 6) // pitch positive looks down, so up is minus
    expect(v.yaw).toBeCloseTo(10, 6)
  })

  it('M4A1: standing shot 1 kicks 0.650 up and 0.350 left (recorded lf-m4a1-s0/s1/s12345-r1; fresh m_iDirection 0 gives a negative lateral kick, weapons.cpp:756/760-762)', () => {
    const g = shoot('m4a1', 300, newGun('m4a1'), false)
    const v = applyViewPunch(0, 0, { pitch: g.punchPitch, yaw: g.punchYaw })
    expect(v.pitch).toBeCloseTo(-0.65, 3)
    expect(v.yaw).toBeCloseTo(-0.35, 3)
  })

  it('glock: sustained fire leaves the camera exactly where the mouse put it (recorded 0.000)', () => {
    const g = newGun('glock18')
    for (let n = 0; n < 12; n++) shoot('glock18', 300 + n * 16, g)
    const v = applyViewPunch(33, -7, { pitch: g.punchPitch, yaw: g.punchYaw })
    expect(v).toEqual({ yaw: 33, pitch: -7 })
  })

  it('maps positive and negative sim punchYaw to matching camera yaw changes', () => {
    expect(applyViewPunch(10, 0, { pitch: 1, yaw: 0.5 })).toEqual({ yaw: 10.5, pitch: -1 })
    expect(applyViewPunch(10, 0, { pitch: 1, yaw: -0.5 })).toEqual({ yaw: 9.5, pitch: -1 })
    // The first M4A1 KickBack is negative: fresh m_iDirection is 0 (weapons.cpp:756/760-762),
    // and the rig confirms punchy=-0.3500 on the first-shot rows of lf-m4a1-s0/s1/s12345-r1.
    const g = shoot('m4a1', 300, newGun('m4a1'), false)
    expect(g.kickDir).toBe(-1)
    expect(applyViewPunch(0, 0, { pitch: g.punchPitch, yaw: g.punchYaw }).yaw).toBeCloseTo(-0.35, 3)
    const flipped = newGun('m4a1')
    flipped.kickDir = 1
    shoot('m4a1', 300, flipped, false)
    expect(
      applyViewPunch(0, 0, { pitch: flipped.punchPitch, yaw: flipped.punchYaw }).yaw,
    ).toBeCloseTo(0.35, 3)
  })

  it('keeps pitch inside the mouse clamp when the kick would push past it', () => {
    expect(applyViewPunch(0, -88, { pitch: 5, yaw: 0 }).pitch).toBe(-89)
  })
})

describe('decayViewPunch', () => {
  it('follows len -= (10 + len*0.5) * 0.01 per 10 ms tick', () => {
    const d = decayViewPunch({ pitch: 2, yaw: 0 }, 0.01)
    expect(d.pitch).toBeCloseTo(2 - (10 + 1) * 0.01, 6)
  })

  it('keeps the direction while shrinking and reaches exactly 0', () => {
    const d = decayViewPunch({ pitch: 3, yaw: 1.5 }, 0.05)
    expect(d.pitch / d.yaw).toBeCloseTo(2, 6)
    expect(Math.hypot(d.pitch, d.yaw)).toBeLessThan(Math.hypot(3, 1.5))
    expect(decayViewPunch({ pitch: 2, yaw: 0 }, 1)).toEqual({ pitch: 0, yaw: 0 })
  })

  it('matches the sim tickGun decay over many ticks, not just one', () => {
    const g = newGun('m4a1')
    g.punchPitch = 3
    g.punchYaw = 1.5
    const tick = 1000
    for (const ticks of [1, 4, 7, 20]) {
      const h = { ...g }
      for (let n = 0; n < ticks; n++) tickGun(h, tick + n)
      const d = decayViewPunch({ pitch: 3, yaw: 1.5 }, ticks * 0.01)
      expect(d.pitch).toBeCloseTo(h.punchPitch, 9)
      expect(d.yaw).toBeCloseTo(h.punchYaw, 9)
    }
  })

  it('is a no-op for zero elapsed time and zero punch', () => {
    expect(decayViewPunch({ pitch: 2, yaw: 1 }, 0)).toEqual({ pitch: 2, yaw: 1 })
    expect(decayViewPunch({ pitch: 0, yaw: 0 }, 0.5)).toEqual({ pitch: 0, yaw: 0 })
  })
})

describe('landing roll', () => {
  it('decays with the full vector length and keeps roll only when present', () => {
    const d = decayViewPunch({ pitch: 3, yaw: 0, roll: 4 }, 0.01)
    const k = (5 - (10 + 5 * 0.5) * 0.01) / 5
    expect(d.pitch).toBeCloseTo(3 * k, 9)
    expect(d.roll).toBeCloseTo(4 * k, 9)
    expect(decayViewPunch({ pitch: 1, yaw: 0 }, 0.01)).not.toHaveProperty('roll')
  })
  it('roll does not move yaw or pitch of the aim', () => {
    expect(applyViewPunch(10, 5, { pitch: 0, yaw: 0, roll: 9 })).toEqual({ yaw: 10, pitch: 5 })
  })
})

describe('landing roll wiring (#23)', () => {
  it('the snapshot punch feeds all three components into the decay input', () => {
    expect(punchFromSnap({ punchPitch: 1, punchYaw: -2, punchRoll: 3 })).toEqual({
      pitch: 1,
      yaw: -2,
      roll: 3,
    })
  })
  it('the renderer decay input keeps the roll through decay', () => {
    const d = decayViewPunch(punchFromSnap({ punchPitch: 0, punchYaw: 0, punchRoll: 10.712 }), 0.01)
    expect(d.roll).toBeCloseTo(DECAY(10.712), 9)
  })
  it('camera roll: rotateZ is called once, with the roll converted to radians (sign [R], unverified)', () => {
    const calls: number[] = []
    applyCameraRoll({ rotateZ: (r) => calls.push(r) }, { pitch: 0, yaw: 0, roll: 10 })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toBeCloseTo(-(10 * Math.PI) / 180, 12)
    expect(Math.abs(calls[0] as number)).toBeCloseTo((10 * Math.PI) / 180, 12) // magnitude is the verified part
  })
  it('zero or absent roll rotates by 0 and never moves aim', () => {
    expect(cameraRollRadians({ pitch: 1, yaw: 2 })).toBe(-0)
    expect(cameraRollRadians({ pitch: 0, yaw: 0, roll: 0 })).toBe(-0)
  })
})

const DECAY = (len: number) => len - (10 + len * 0.5) * 0.01

describe('per-frame camera update (the call main.ts makes)', () => {
  const mk = () => {
    const log: string[] = []
    const camera = {
      position: { x: 0, y: 0, z: 0 },
      lookAt: (x: number, y: number, z: number) =>
        log.push(`lookAt ${x.toFixed(4)} ${y.toFixed(4)} ${z.toFixed(4)}`),
      rotateZ: (r: number) => log.push(`rotateZ ${r}`),
    }
    return { camera, log }
  }
  it('rolls by the snapshot roll after lookAt (roll must come last), decayed by elapsed time', () => {
    const { camera, log } = mk()
    const vp = updateViewCamera(camera, { punchPitch: 0, punchYaw: 0, punchRoll: 10 }, 0, 0, 0)
    expect(log).toHaveLength(2)
    expect(log[0]).toMatch(/^lookAt/)
    expect(log[1]).toBe(`rotateZ ${-(10 * Math.PI) / 180}`)
    expect(vp.roll).toBe(10)
    const { camera: c2, log: l2 } = mk()
    updateViewCamera(c2, { punchPitch: 0, punchYaw: 0, punchRoll: 10 }, 0, 0, 5)
    expect(l2[1]).toMatch(/^rotateZ -?0$/) // fully decayed (0 may print as -0)
  })
  it('no roll in the snapshot means rotateZ by zero; pitch kick still moves the look target', () => {
    const { camera, log } = mk()
    updateViewCamera(camera, { punchPitch: 5, punchYaw: 0, punchRoll: 0 }, 0, 0, 0)
    expect(log[1]).toMatch(/^rotateZ -?0$/)
    const { camera: c0, log: l0 } = mk()
    updateViewCamera(c0, { punchPitch: 0, punchYaw: 0, punchRoll: 0 }, 0, 0, 0)
    expect(log[0]).not.toBe(l0[0])
  })
  it('strafe roll (row 1.162) adds to the landing roll in one rotateZ, and leaves the returned punch alone', () => {
    const { camera, log } = mk()
    const vp = updateViewCamera(
      camera,
      { punchPitch: 0, punchYaw: 0, punchRoll: 10 },
      0,
      0,
      0,
      [0, -250, 0],
    )
    // landing 10 deg + strafe 2.6 deg, one rotation after lookAt
    expect(log).toHaveLength(2)
    expect(log[1]).toBe(`rotateZ ${-((10 + 2.6) * Math.PI) / 180}`)
    expect(vp.roll).toBe(10)
  })
  it('strafe roll alone rotates the camera; omitting velocity keeps the old behaviour', () => {
    const { camera, log } = mk()
    updateViewCamera(camera, { punchPitch: 0, punchYaw: 0, punchRoll: 0 }, 0, 0, 0, [0, -250, 0])
    expect(log[1]).toBe(`rotateZ ${-(2.6 * Math.PI) / 180}`)
    const { camera: c0, log: l0 } = mk()
    updateViewCamera(c0, { punchPitch: 0, punchYaw: 0, punchRoll: 0 }, 0, 0, 0)
    expect(l0[1]).toMatch(/^rotateZ -?0$/)
  })
  it('strafe roll reads the side component against the PUNCHED view yaw (source adds punchangle first)', () => {
    const { camera, log } = mk()
    // punch yaw 90 turns the view so +x motion is a full right strafe
    updateViewCamera(camera, { punchPitch: 0, punchYaw: 90, punchRoll: 0 }, 0, 0, 0, [250, 0, 0])
    expect(Number((log[1] as string).split(' ')[1])).toBeCloseTo(-(2.6 * Math.PI) / 180, 8)
  })
})
