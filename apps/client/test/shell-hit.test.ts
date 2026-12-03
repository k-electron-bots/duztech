import * as THREE from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SHELL_HALF_HEIGHT,
  SHELL_LIFE_MS,
  ejectDelayMs,
  ejectShell,
  hitMarkerFor,
  markerAfter,
  shellAlpha,
  shellFloorZ,
  stepShell,
} from '../src/shell'

// Issue #53 slice 2: shell ejection and attacker hit confirmation. Presentation only. Casing model, physics numbers and marker look are [U].
describe('shell ejection timing ([R] server schedule)', () => {
  it('AWP ejects 0.55 s after the shot (end of the bolt cycle), every other gun at the shot', () => {
    expect(ejectDelayMs('awp')).toBe(550)
    expect(ejectDelayMs('m4a1')).toBe(0)
    expect(ejectDelayMs('usp')).toBe(0)
    expect(ejectDelayMs('glock18')).toBe(0)
  })
  it('the knife ejects nothing', () => {
    expect(ejectDelayMs('knife')).toBeNull()
  })
})

describe('shell physics ([U] numbers)', () => {
  const s0 = {
    pos: [0, 0, 100] as [number, number, number],
    vel: [50, 0, 40] as [number, number, number],
    ageMs: 0,
  }
  it('gravity pulls it down and velocity moves it', () => {
    const s = stepShell(s0, 0.1, 0)
    expect(s.pos[0]).toBeCloseTo(5, 6)
    expect(s.vel[2]).toBeLessThan(40)
    expect(s.ageMs).toBeCloseTo(100, 6)
  })
  it('bounces off the floor and loses energy, never goes below it', () => {
    let s = {
      pos: [0, 0, 5] as [number, number, number],
      vel: [0, 0, -300] as [number, number, number],
      ageMs: 0,
    }
    s = stepShell(s, 0.05, 0)
    expect(s.pos[2]).toBeGreaterThanOrEqual(0)
    expect(s.vel[2]).toBeGreaterThan(0)
    expect(s.vel[2]).toBeLessThan(300)
  })
  it('a shell that would end just under the floor is clamped onto it', () => {
    const s = stepShell({ pos: [0, 0, 1], vel: [0, 0, -60], ageMs: 0 }, 0.05, 0)
    expect(s.pos[2]).toBe(0)
  })
  it('fades out over the last 400 ms of its life and is opaque before that', () => {
    expect(SHELL_LIFE_MS).toBe(1500)
    expect(shellAlpha(0)).toBe(1)
    expect(shellAlpha(200)).toBe(1)
    expect(shellAlpha(1100)).toBe(1)
    expect(shellAlpha(1300)).toBeCloseTo(0.5, 6)
    expect(shellAlpha(1500)).toBe(0)
    expect(shellAlpha(2000)).toBe(0)
  })
})

describe('attacker hit confirmation', () => {
  it('a body hit is a short white marker', () => {
    const m = hitMarkerFor('chest', false)
    expect(m.color).toBe('#fff')
    expect(m.ms).toBe(120)
  })
  it('a headshot is distinct (red, longer)', () => {
    const m = hitMarkerFor('head', false)
    expect(m.color).not.toBe(hitMarkerFor('chest', false).color)
    expect(m.ms).toBeGreaterThan(120)
  })
  it('a kill is the longest and red', () => {
    const k = hitMarkerFor('chest', true)
    expect(k.color).toBe('#f33')
    expect(k.ms).toBeGreaterThan(hitMarkerFor('head', false).ms)
  })
})

describe('shell floor and bounce (#55 review)', () => {
  it('the floor is the shooter feet plus half the casing height, standing or ducked', () => {
    expect(SHELL_HALF_HEIGHT).toBe(0.75)
    expect(shellFloorZ(-64)).toBeCloseTo(-63.25, 9)
    expect(shellFloorZ(-40)).toBeCloseTo(-39.25, 9)
  })
  it('a bounce damps the horizontal speed to 60% and flips and scales the vertical speed by 0.4', () => {
    const s = stepShell({ pos: [0, 0, 0.5], vel: [100, -50, -200], ageMs: 0 }, 0.01, 0)
    expect(s.vel[0]).toBeCloseTo(60, 6)
    expect(s.vel[1]).toBeCloseTo(-30, 6)
    expect(s.vel[2]).toBeCloseTo(0.4 * (200 + 8), 6)
  })
})

describe('hit marker priority', () => {
  it('a body hit never cuts a running kill or headshot marker short', () => {
    const kill = markerAfter(null, 'chest', true, 1000)
    expect(kill.until).toBe(1400)
    expect(markerAfter(kill, 'chest', false, 1100)).toBe(kill)
    const head = markerAfter(null, 'head', false, 1000)
    expect(markerAfter(head, 'legs', false, 1100)).toBe(head)
  })
  it('a stronger or expired marker replaces the current one', () => {
    const body = markerAfter(null, 'chest', false, 1000)
    expect(markerAfter(body, 'head', false, 1050).color).toBe('#f33')
    const kill = markerAfter(null, 'chest', true, 1000)
    expect(markerAfter(kill, 'chest', false, 1500).until).toBe(1620)
  })
})

// Regression (#55 review): the casing floor must come from the shooter's sim feet z through ejectShell itself,
// not from a camera-derived magic offset (camera height changes with duck and pitch, so the old p.z-36-2
// drifted: feet+9 standing, feet-14 ducked).
describe('shell ejection (through ejectShell itself)', () => {
  afterEach(() => vi.useRealTimers())
  const rig = (camZ: number) => {
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera()
    camera.position.set(10, -20, camZ) // arbitrary camera spot a camera-derived floor would misread
    return { scene, camera, geo: new THREE.BoxGeometry(5, 1.5, 1.5) }
  }
  it('the floor is the shooter sim feet z + half the casing height, whatever the camera height', () => {
    vi.useFakeTimers()
    const out: { floor: number }[] = []
    ejectShell(rig(1000), 'm4a1', -256, (v) => out.push(v))
    ejectShell(rig(-400), 'm4a1', -256, (v) => out.push(v))
    vi.runAllTimers()
    expect(out).toHaveLength(2)
    expect(out[0]?.floor).toBe(shellFloorZ(-256))
    expect(out[1]?.floor).toBe(shellFloorZ(-256))
    expect(out[0]?.floor).toBe(-256 + SHELL_HALF_HEIGHT)
  })
  it('AWP brass waits out the 0.55 s bolt cycle; the knife ejects nothing', () => {
    vi.useFakeTimers()
    const out: { floor: number }[] = []
    const r = rig(0)
    ejectShell(r, 'awp', 100, (v) => out.push(v))
    vi.advanceTimersByTime(549)
    expect(out).toHaveLength(0)
    vi.advanceTimersByTime(1)
    expect(out).toHaveLength(1)
    expect(out[0]?.floor).toBe(shellFloorZ(100))
    ejectShell(r, 'knife', 100, (v) => out.push(v))
    vi.runAllTimers()
    expect(out).toHaveLength(1)
  })
  it('the casing mesh joins the scene with the ejection position and velocity', () => {
    vi.useFakeTimers()
    const r = rig(0)
    const out: { m: THREE.Mesh; s: { pos: number[]; vel: number[] }; floor: number }[] = []
    ejectShell(r, 'usp', 0, (v) => out.push(v as never))
    vi.runAllTimers()
    expect(out).toHaveLength(1)
    expect(r.scene.children).toContain(out[0]?.m)
    // camera frame: up is +Y, right is +X (the sim's z-up world is mapped by the camera rig)
    expect(out[0]?.s.vel[1]).toBeGreaterThan(0) // tossed upward
    expect(out[0]?.s.vel[0]).toBeGreaterThan(0) // and to the right
  })
})
