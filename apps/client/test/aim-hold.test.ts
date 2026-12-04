import { describe, expect, it } from 'vitest'
import { type AimPlayer, AimTracker, MAX_ID_RANGE, playerAtCrosshair } from '../src/aim-name'

// Row 1.138 follow-up, source: CBasePlayer::UpdateStatusBar. A teammate's health % comes with the
// name (mp_playerid_showhealth default 1 = teammates only). When the trace hits NOTHING (flFraction
// 1: open air for the whole range) the previous target is held for 2 s; a wall or any other entity
// hit clears it at once. A blocking enemy (even in teamonly mode) is the entity the trace hits.
const pl = (over: Partial<AimPlayer> = {}): AimPlayer => ({
  id: 2,
  name: 'Ana',
  team: 'CT',
  pos: [200, 0, 0],
  ducked: false,
  alive: true,
  health: 100,
  ...over,
})
const q = (players: AimPlayer[], over = {}) => ({
  eye: [0, 0, 17] as [number, number, number],
  dir: [1, 0, 0] as [number, number, number],
  myId: 1,
  myTeam: 'CT' as const,
  players,
  worldDist: () => 1e9,
  ...over,
})

describe('teammate health with the name', () => {
  it('health percent is float32 like the server: 29, 53, 57, 58, 59 give 29, 52, 57, 58, 58', () => {
    const want: Record<number, number> = { 29: 29, 53: 52, 57: 57, 58: 58, 59: 58 }
    for (const [h, w] of Object.entries(want))
      expect(playerAtCrosshair(q([pl({ health: Number(h) })]))?.health).toBe(w)
  })
  it('a teammate carries health percent, truncated', () => {
    expect(playerAtCrosshair(q([pl({ health: 87.9 })]))?.health).toBe(87)
    expect(playerAtCrosshair(q([pl({ health: 100 })]))?.health).toBe(100)
  })
  it('an enemy carries no health in the default mode (showhealth 1)', () => {
    expect(playerAtCrosshair(q([pl({ team: 'T', health: 50 })]))?.health).toBeUndefined()
  })
})

describe('the trace hits the nearest entity, named or not', () => {
  it('in teamonly mode an enemy in front blocks the teammate behind', () => {
    const ps = [pl({ id: 3, name: 'Zed', team: 'T', pos: [100, 0, 0] }), pl()]
    expect(playerAtCrosshair(q(ps, { mode: 'teamonly' }))).toBeNull()
    expect(playerAtCrosshair(q(ps))?.name).toBe('Zed') // everyone mode: the enemy is named, mate hidden behind
  })
})

describe('AimTracker 2 s hold', () => {
  const t0 = 1000
  it('holds the last target for 2 s while the ray is open air, then drops it', () => {
    const tr = new AimTracker()
    expect(tr.update(t0, q([pl()]))?.name).toBe('Ana')
    expect(tr.update(t0 + 1999, q([]))?.name).toBe('Ana')
    expect(tr.update(t0 + 2000, q([]))).toBeNull()
  })
  it('the hold keeps the held health value', () => {
    const tr = new AimTracker()
    tr.update(t0, q([pl({ health: 40 })]))
    expect(tr.update(t0 + 500, q([]))?.health).toBe(40)
  })
  it('a wall in range clears it at once', () => {
    const tr = new AimTracker()
    tr.update(t0, q([pl()]))
    expect(tr.update(t0 + 100, q([], { worldDist: () => MAX_ID_RANGE - 1 }))).toBeNull()
    expect(tr.update(t0 + 200, q([]))).toBeNull() // and the hold does not come back
  })
  it('a wall at exactly the range counts as open air (the trace ends clear)', () => {
    const tr = new AimTracker()
    tr.update(t0, q([pl()]))
    expect(tr.update(t0 + 100, q([], { worldDist: () => MAX_ID_RANGE }))?.name).toBe('Ana')
  })
  it('hitting any other entity (an enemy, even unnamed in teamonly) clears the hold', () => {
    const tr = new AimTracker()
    tr.update(t0, q([pl()]))
    const enemy = pl({ id: 3, team: 'T', pos: [150, 0, 0] })
    expect(tr.update(t0 + 100, q([enemy], { mode: 'teamonly' }))).toBeNull()
    expect(tr.update(t0 + 200, q([]))).toBeNull()
  })
  it('a new target replaces the held one and restarts the 2 s', () => {
    const tr = new AimTracker()
    tr.update(t0, q([pl()]))
    expect(tr.update(t0 + 1500, q([pl({ id: 4, name: 'Bo' })]))?.name).toBe('Bo')
    expect(tr.update(t0 + 3000, q([]))?.name).toBe('Bo')
    expect(tr.update(t0 + 3500, q([]))).toBeNull()
  })
})
