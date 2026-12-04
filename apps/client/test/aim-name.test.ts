import { describe, expect, it } from 'vitest'
import { type AimPlayer, playerAtCrosshair } from '../src/aim-name'

// Row 1.138 [U]: the reference HUD shows a teammate's name when the crosshair is on them, and no
// enemy names in the default mode. The reference code is closed client, so range, fade and the
// exact hit volume are interpretations (the player hull box).
const mate = (over: Partial<AimPlayer> = {}): AimPlayer => ({
  id: 2,
  name: 'Ana',
  team: 'CT',
  pos: [200, 0, 0],
  ducked: false,
  alive: true,
  ...over,
})
const look = (players: AimPlayer[], over = {}) => lookFull(players, over)?.name ?? null
const lookFull = (players: AimPlayer[], over = {}) =>
  playerAtCrosshair({
    eye: [0, 0, 17],
    dir: [1, 0, 0],
    myId: 1,
    myTeam: 'CT',
    players,
    worldDist: () => 1e9,
    ...over,
  })

describe('playerAtCrosshair', () => {
  it('names a living teammate under the crosshair', () => {
    expect(look([mate()])).toBe('Ana')
  })
  it('names an enemy too in the default mode (mp_playerid 0), flagged as not a mate', () => {
    expect(lookFull([mate({ team: 'T' })])).toEqual({ name: 'Ana', mate: false })
    expect(lookFull([mate()])).toEqual({ name: 'Ana', mate: true, health: 100 })
  })
  it('mp_playerid 1 names only teammates, 2 names nobody', () => {
    expect(look([mate({ team: 'T' })], { mode: 'teamonly' })).toBeNull()
    expect(look([mate()], { mode: 'teamonly' })).toBe('Ana')
    expect(look([mate()], { mode: 'off' })).toBeNull()
  })
  it('range is MAX_ID_RANGE 2048 from the eye', () => {
    expect(look([mate({ pos: [2000, 0, 0] })])).toBe('Ana') // box face at 1984
    expect(look([mate({ pos: [2100, 0, 0] })])).toBeNull() // face at 2084
    expect(look([mate({ pos: [2064, 0, 0] })])).toBe('Ana') // face at exactly 2048
    expect(look([mate({ pos: [2065, 0, 0] })])).toBeNull()
  })
  it('z edges: top and bottom of the standing box', () => {
    expect(look([mate()], { eye: [0, 0, 35.9] })).toBe('Ana')
    expect(look([mate()], { eye: [0, 0, 36.1] })).toBeNull()
    expect(look([mate()], { eye: [0, 0, -35.9] })).toBe('Ana')
    expect(look([mate()], { eye: [0, 0, -36.1] })).toBeNull()
  })
  it('a player behind the eye is null', () => {
    expect(look([mate({ pos: [-200, 0, 0] })])).toBeNull()
  })
  it('pitch: looking down at a closer player hits, level over the head misses', () => {
    const d = [Math.cos(0.2), 0, -Math.sin(0.2)]
    expect(look([mate({ pos: [100, 0, -20] })], { eye: [0, 0, 17], dir: d })).toBe('Ana')
    expect(look([mate({ pos: [100, 0, -20] })], { eye: [0, 0, 80], dir: [1, 0, 0] })).toBeNull()
  })
  it('diagonal ray in the xy plane', () => {
    const r = Math.SQRT1_2
    expect(look([mate({ pos: [100, 100, 0] })], { dir: [r, r, 0] })).toBe('Ana')
  })
  it('an eye inside the box names it (entry distance 0)', () => {
    expect(look([mate({ pos: [0, 0, 0] })], { eye: [0, 0, 5] })).toBe('Ana')
  })
  it('ignores a dead teammate and yourself', () => {
    expect(look([mate({ alive: false })])).toBeNull()
    expect(look([mate({ id: 1 })])).toBeNull()
  })
  it('needs the crosshair on the hull: a miss to the side is null', () => {
    expect(look([mate({ pos: [200, 40, 0] })])).toBeNull()
    expect(look([mate({ pos: [200, 15, 0] })])).toBe('Ana')
    expect(look([mate({ pos: [200, 17, 0] })])).toBeNull() // the box edge is +-16
  })
  it('a wall in front hides the name', () => {
    expect(look([mate()], { worldDist: () => 100 })).toBeNull()
    expect(look([mate()], { worldDist: () => 300 })).toBe('Ana')
    expect(look([mate()], { worldDist: () => 184 })).toBeNull() // wall exactly at the box face
    expect(look([mate()], { worldDist: () => 184.5 })).toBe('Ana')
  })
  it('the nearest teammate on the ray wins', () => {
    expect(look([mate({ id: 3, name: 'Far', pos: [400, 0, 0] }), mate({ name: 'Near' })])).toBe(
      'Near',
    )
  })
  it('a ducked teammate has a shorter box: aiming over the top misses', () => {
    // eye z 17 is inside the standing box (-36..36) and the ducked one (-18..18) at pos z 0; raise the ray.
    expect(look([mate({ ducked: true })], { eye: [0, 0, 30] })).toBeNull()
    expect(look([mate({ ducked: false })], { eye: [0, 0, 30] })).toBe('Ana')
  })
  it('looks along an arbitrary direction (yaw 90)', () => {
    expect(look([mate({ pos: [0, 200, 0] })], { dir: [0, 1, 0] })).toBe('Ana')
  })
})
