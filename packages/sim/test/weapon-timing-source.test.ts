import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DEPLOY_TICKS,
  countdownFrames,
  newGun,
  startReload,
  toggleSilencer,
} from '../src/gun'
import { weapon } from '../src/weapons'

// Gameplay-feel timing audit (12-04): the timers that gate actions for the five in-game weapons, against the
// reference source tree. Seconds in the comments are the source constants; ticks are at 100/s. [R] source-read.
describe('action timers vs source (wpn_shared/wpn_<id>.cpp)', () => {
  it('deploy: DefaultDeploy 0.75 s for knife, USP, Glock-18, M4A1; the AWP overrides to 1.45 s with a 1.0 s scope lock', () => {
    expect(DEFAULT_DEPLOY_TICKS).toBe(75)
    for (const id of ['knife', 'usp', 'glock18', 'm4a1'])
      expect(weapon(id).deployTicks).toBeUndefined()
    expect(weapon('awp').deployTicks).toBe(145) // wpn_awp.cpp:65 GetNextAttackDelay(1.45)
    expect(weapon('awp').scopeLockTicks).toBe(100) // wpn_awp.cpp:67 +1.0
  })
  it('reload times: USP 2.7 (USP_RELOAD_TIME), Glock-18 2.2, M4A1 3.05, AWP 2.5', () => {
    expect(weapon('usp').reload).toBe(2.7)
    expect(weapon('glock18').reload).toBe(2.2)
    expect(weapon('m4a1').reload).toBe(3.05)
    expect(weapon('awp').reload).toBe(2.5)
    // The reload runs the source countdown (m_flNextAttack decremented by gpGlobals->frametime,
    // float32 0.01, each frame, fires at <= 0): 3.05 needs 306 frames, not ticksOf 305 (AK 2.45 ->
    // 246 in the session oracle, f828->f1074). The old harness frame counts (USP 270, M4A1 tap 323
    // -> refill 629) counted the frames BETWEEN press and refill exclusive; the countdown lands the
    // refill one frame later inclusive, so the two conventions differ by exactly one.
    const g = newGun('m4a1')
    g.ammo = 10
    g.reserve = 90
    expect(startReload(g, 1000)).toBe(true)
    expect(g.reloadDoneTick).toBe(1306)
    const u = newGun('usp')
    u.ammo = 5
    expect(startReload(u, 1000)).toBe(true)
    expect(u.reloadDoneTick).toBe(1271) // 2.7 s -> 271, not 270
    const gl = newGun('glock18')
    gl.ammo = 5
    expect(startReload(gl, 1000)).toBe(true)
    expect(gl.reloadDoneTick).toBe(1221) // 2.2 s -> 221, not 220
  })
  it('countdownFrames: the float32 chain for every stock reload time (one frame past ticksOf)', () => {
    // Same chain as the AK 2.45 -> 246 oracle pin, computed for the other source reload constants:
    // the float32 accumulation of sec - n x frametime(0.01) is still positive at n = sec x 100, so
    // the timer fires one frame later than ticksOf.
    const table: [number, number][] = [
      [2.2, 221], // glock18 (weapons.h GLOCK18_RELOAD_TIME)
      [2.45, 246], // ak47 - oracle-pinned (session fixture f828 -> f1074)
      [2.5, 251], // awp
      [2.6, 261],
      [2.7, 271], // usp
      [3.0, 301],
      [3.05, 306], // m4a1
      [3.2, 321],
      [3.3, 331],
      [3.35, 336],
      [3.5, 351],
    ]
    for (const [sec, frames] of table) expect(countdownFrames(sec)).toBe(frames)
  })
  it('silencer toggle: USP 3.13 s (USP_ADJUST_SIL_TIME under the fixes flag, weapons.h:518-522), M4A1 2.0 s (wpn_m4a1.cpp:95, no FIXES variant); both block firing for that long', () => {
    expect(weapon('usp').silencer?.toggleSeconds).toBe(3.13)
    expect(weapon('m4a1').silencer?.toggleSeconds).toBe(2)
    for (const [id, ticks] of [
      ['usp', 313],
      ['m4a1', 200],
    ] as const) {
      const g = newGun(id)
      expect(toggleSilencer(g, 1000)).toBe(true)
      expect(g.nextFireTick).toBe(1000 + ticks)
      expect(toggleSilencer(g, 1000 + ticks - 1)).toBe(false) // still locked
      expect(toggleSilencer(g, 1000 + ticks)).toBe(true)
    }
  })
  it('Glock burst toggle gate 0.3 s; burst refire gate rig-bracketed at 0.5 s', () => {
    expect(weapon('glock18').burst?.toggleTicks).toBe(31) // wpn_glock18.cpp:111: 0.3f is still positive after 30 decrements
    expect(weapon('glock18').burst?.gateTicks).toBe(51) // oracle 12-04 tap-pair (weapons-burst-glock): the 0.5f countdown crosses at 51
  })
  it('fire cycles: USP and Glock-18 semi 0.15 s (0.225 - 0.075, 0.2 - 0.05), M4A1 0.0875 s, AWP 1.45 s', () => {
    expect(weapon('usp').rpm).toBe(400)
    expect(weapon('glock18').rpm).toBe(400)
    expect(weapon('m4a1').cycleTicks).toBe(9)
    expect(weapon('awp').cycleTicks).toBe(146)
  })
})
