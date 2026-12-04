import { describe, expect, it } from 'vitest'
import {
  RADAR_MAX_RADIUS,
  RadarTracker,
  markerKind,
  radarVisible,
  worldToRadar,
} from '../src/radar'

// Row 1.92, client seam. [R] WorldToRadar: offset = viewYaw - atan2(diff); radius = min(|diff|/32,
// maxRadius); x = radius sin(offset); y = -radius cos(offset) (screen y down: ahead is up);
// z = self.z - obj.z. Marker: |z| < 128 dot, z <= -128 T (teammate higher), z >= 128 flipped T.
const at = (self: [number, number, number], obj: [number, number, number], yaw: number) =>
  worldToRadar(self, obj, yaw)

describe('worldToRadar (row 1.92)', () => {
  it('straight ahead is up, 32 u per pixel', () => {
    const r = at([0, 0, 0], [320, 0, 0], 0)
    expect(r.x).toBeCloseTo(0, 5)
    expect(r.y).toBeCloseTo(-10, 5)
  })
  it('the radar rotates with the view yaw: to the right of the view is +x', () => {
    // facing +y (yaw 90), an object at +x (east) is to the right
    const r = at([0, 0, 0], [320, 0, 0], 90)
    expect(r.x).toBeCloseTo(10, 5)
    expect(r.y).toBeCloseTo(0, 5)
  })
  it('behind is down, left is -x', () => {
    expect(at([0, 0, 0], [-320, 0, 0], 0).y).toBeCloseTo(10, 5)
    expect(at([0, 0, 0], [0, 320, 0], 0).x).toBeCloseTo(-10, 5)
  })
  it('beyond the edge the dot pins to the max radius at the same bearing', () => {
    const r = at([0, 0, 0], [100000, 0, 0], 0)
    expect(Math.hypot(r.x, r.y)).toBeCloseTo(RADAR_MAX_RADIUS, 5)
    expect(r.y).toBeLessThan(0)
  })
  it('z is self minus object, offsets are relative to the local player', () => {
    expect(at([100, 100, 50], [100, 100, 10], 0).z).toBe(40)
    const r = at([1000, 1000, 0], [1320, 1000, 0], 0)
    expect(r.y).toBeCloseTo(-10, 5)
  })
  it('a coincident teammate does not produce NaN', () => {
    const r = at([5, 5, 0], [5, 5, 0], 33)
    expect(Number.isFinite(r.x) && Number.isFinite(r.y)).toBe(true)
  })
})

describe('markerKind (row 1.92)', () => {
  it('dot inside +-128 exclusive, T at -128 or lower, flipped T at 128 or higher', () => {
    expect(markerKind(127.9)).toBe('dot')
    expect(markerKind(-127.9)).toBe('dot')
    expect(markerKind(-128)).toBe('above')
    expect(markerKind(128)).toBe('below')
  })
})

describe('RadarTracker (row 1.92)', () => {
  const me = { id: 1, team: 'T' as const, alive: true, pos: [0, 0, 0] as [number, number, number] }
  const p = (id: number, team: 'T' | 'CT', alive = true) => ({ id, team, alive })
  it('draws living teammates from the last radar position, not the snapshot position', () => {
    const t = new RadarTracker()
    t.onEvent({ t: 'radar', id: 2, team: 'T', pos: [320, 0, 0] })
    const m = t.markers(me, 0, [p(1, 'T'), p(2, 'T')])
    expect(m).toHaveLength(1)
    expect(m[0]?.id).toBe(2)
    expect(m[0]?.y).toBeCloseTo(-10, 5)
    t.onEvent({ t: 'radar', id: 2, team: 'T', pos: [640, 0, 0] })
    expect(t.markers(me, 0, [p(1, 'T'), p(2, 'T')])[0]?.y).toBeCloseTo(-20, 5)
  })
  it('skips self, dead, enemy and teammates with no radar message yet', () => {
    const t = new RadarTracker()
    t.onEvent({ t: 'radar', id: 1, team: 'T', pos: [10, 0, 0] })
    t.onEvent({ t: 'radar', id: 2, team: 'T', pos: [10, 0, 0] })
    t.onEvent({ t: 'radar', id: 3, team: 'CT', pos: [10, 0, 0] })
    const m = t.markers(me, 0, [p(1, 'T'), p(2, 'T', false), p(3, 'CT'), p(4, 'T')])
    expect(m).toEqual([])
  })
  it('draws nothing when the local player is dead', () => {
    const t = new RadarTracker()
    t.onEvent({ t: 'radar', id: 2, team: 'T', pos: [320, 0, 0] })
    expect(t.markers({ ...me, alive: false }, 0, [p(2, 'T')])).toEqual([])
  })
})

describe('radarVisible (row 1.92)', () => {
  it('shown only while the local player is alive', () => {
    expect(radarVisible({ alive: true })).toBe(true)
    expect(radarVisible({ alive: false })).toBe(false)
    expect(radarVisible(undefined)).toBe(false)
  })
})
