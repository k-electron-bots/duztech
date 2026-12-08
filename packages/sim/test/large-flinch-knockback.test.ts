import { describe, expect, it } from 'vitest'
import { takeDamageImpulse } from '../src/damage'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer } from '../src/movement'

// awp large-flinch knockback of a standing victim: rig MEASURED (path 2, relayed 9:54 PM, 3 seeds, n=2, r1=r2): ground speed along the shot line at
// +1 tick after the hit, then per tick: 107.7, 69.2, 44.0, 27.4, 16.2, 8.5, 3.1, 0 (u/s).
// Derivation from the source, not fitted: TakeDamageImpulse (player.cpp:1245-1250) adds 170 along victim minus attacker and sets the modifier to 0.65;
// PreThink (player.cpp:4777-4786) then, each frame while the modifier is below 1, adds 0.01 and scales the velocity by the new value, before the move
// step; PM_Friction takes drop = max(speed, stopspeed 75) * 4 * 0.01. These numbers were relayed before this derivation was run: the match is a
// check against known data, with constants already in the sim (STOP_SPEED 75, FRICTION 4), not a blind a priori prediction.
const RIG = [107.7, 69.2, 44.0, 27.4, 16.2, 8.5, 3.1, 0]
const CMD = { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: 0 }

function run(): number[] {
  const map = loadArena()
  const m = newPlayerMove([-1929.99, -987.99, -27.9688 - 36], 180)
  for (let i = 0; i < 20; i++) stepPlayer(map.bsp, m, CMD, 250) // settle: on the ground, zero velocity
  takeDamageImpulse([-2129.99, -987.99, -27.9688 - 36], m.pos, m, 170, 0.65)
  const out: number[] = []
  for (let t = 0; t < RIG.length; t++) {
    stepPlayer(map.bsp, m, CMD, 250)
    out.push(Math.hypot(m.vel[0], m.vel[1]))
  }
  return out
}
describe('large flinch knockback, per tick speed (awp, standing victim)', () => {
  it('matches the rig within 0.1 u/s on every tick', () => {
    const v = run()
    for (const [i, x] of v.entries()) expect(Math.abs(x - (RIG[i] as number))).toBeLessThan(0.1)
  })
  it('mutant: stopspeed 100 instead of 75 fails (model check by hand)', () => {
    // 112.2 -> 107.71; then 72.17 with control 100 gives 68.17, not 69.2
    const a = 107.712 * 0.67
    expect(Math.abs(a - 100 * 0.04 - 69.2)).toBeGreaterThan(0.5)
  })
})
