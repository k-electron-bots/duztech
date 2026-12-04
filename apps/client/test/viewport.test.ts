import { describe, expect, it } from 'vitest'
import { cameraZoomFovDeg, horizontalFov, layoutViewport, verticalFov } from '../src/viewport'

// Spec 008. FOV numbers: Xash3D FWGS cl_view.c V_AdjustFov port (row 1.57), public stock values
// 90 / 100.39 / 106.26 (ValveSoftware/halflife#1978). Bars: Karim, Dec 4.
const deg = (r: number) => (r * 180) / Math.PI

describe('layoutViewport: only 4:3, 16:10, 16:9 are ever rendered', () => {
  it.each([
    [1280, 720, 1280, 720, 0, 0, '16:9'],
    [1440, 900, 1440, 900, 0, 0, '16:10'],
    [1024, 768, 1024, 768, 0, 0, '4:3'],
    [2560, 1080, 1920, 1080, 320, 0, '16:9'],
    [900, 900, 900, 675, 0, 112, '4:3'],
  ])('%ix%i -> %ix%i at x=%i y=%i (%s)', (w, h, vw, vh, x, y, name) => {
    const v = layoutViewport(w, h)
    expect(v).toMatchObject({ width: vw, height: vh, x, y, name })
  })
  it('between 4:3 and 16:9 picks the nearest ratio and bars the remainder', () => {
    // 1600x900 is 16:9 exactly; 1366x768 is 1.7786 -> 16:9 with a hair of pillarbox
    const a = layoutViewport(1366, 768)
    expect(a.name).toBe('16:9')
    expect(a.width / a.height).toBeCloseTo(16 / 9, 2)
    expect(a.x).toBeGreaterThanOrEqual(0)
    // 1280x1024 (5:4) is taller than 4:3: 4:3 letterbox
    const b = layoutViewport(1280, 1024)
    expect(b).toMatchObject({ name: '4:3', width: 1280, height: 960, x: 0, y: 32 })
    // 1.5 (3:2) is nearer 16:10 (1.6) than 4:3 in log distance
    const c = layoutViewport(1500, 1000)
    expect(c.name).toBe('16:10')
    expect(c.width).toBeLessThanOrEqual(1500)
    expect(c.height).toBeLessThanOrEqual(1000)
  })
  it('the rectangle always fits the window, is centered and has an exact reference ratio', () => {
    for (const [w, h] of [
      [800, 600],
      [1920, 1200],
      [3440, 1440],
      [500, 1000],
      [1000, 400],
      [1366, 768],
    ] as const) {
      const v = layoutViewport(w, h)
      expect(v.x + v.width).toBeLessThanOrEqual(w)
      expect(v.y + v.height).toBeLessThanOrEqual(h)
      expect(Math.abs(w - v.width - 2 * v.x)).toBeLessThanOrEqual(1)
      expect(Math.abs(h - v.height - 2 * v.y)).toBeLessThanOrEqual(1)
      const r = v.width / v.height
      expect([4 / 3, 16 / 10, 16 / 9].some((q) => Math.abs(r - q) < 0.01)).toBe(true)
    }
  })
})

describe('FOV per reference ratio, default_fov 90 (row 1.57)', () => {
  const V = 73.7398
  it.each([
    [4 / 3, 90, V],
    [16 / 10, 100.3893, V],
    [16 / 9, 106.2602, V],
  ])('aspect %f: horizontal %f, vertical %f', (aspect, h, v) => {
    expect(deg(verticalFov(90))).toBeCloseTo(v, 3)
    expect(deg(horizontalFov(90, aspect))).toBeCloseTo(h, 3)
  })
  it('zoom FOVs are 4:3 horizontal and keep their 4:3 vertical extent', () => {
    expect(deg(verticalFov(40))).toBeCloseTo(
      2 * deg(Math.atan(Math.tan((40 * Math.PI) / 360) * 0.75)),
      6,
    )
    expect(deg(horizontalFov(40, 4 / 3))).toBeCloseTo(40, 6)
  })
})

describe('log-distance ratio choice (not linear)', () => {
  it('1463x1000 is between the log midpoint 1.4606 and the linear midpoint 1.4667: 16:10', () => {
    expect(layoutViewport(1463, 1000).name).toBe('16:10')
    // just under the log midpoint goes to 4:3
    expect(layoutViewport(1459, 1000).name).toBe('4:3')
  })
})

describe('zoom FOV pins (4:3 horizontal in, vertical/horizontal out)', () => {
  it.each([
    [40, 30.5369, 47.188, 51.774],
    [10, 7.5083, 11.987, 13.307],
  ])('fov %i: vertical %f, horizontal %f at 16:10, %f at 16:9', (f, v, h1610, h169) => {
    expect(deg(verticalFov(f))).toBeCloseTo(v, 3)
    expect(deg(horizontalFov(f, 16 / 10))).toBeCloseTo(h1610, 3)
    expect(deg(horizontalFov(f, 16 / 9))).toBeCloseTo(h169, 3)
  })
  it('the camera zoom seam feeds the 4:3 horizontal scope FOV through the vertical conversion', () => {
    expect(cameraZoomFovDeg([40, 10], 0)).toBeCloseTo(73.7398, 3)
    expect(cameraZoomFovDeg([40, 10], 1)).toBeCloseTo(30.5369, 3)
    expect(cameraZoomFovDeg([40, 10], 2)).toBeCloseTo(7.5083, 3)
  })
})
