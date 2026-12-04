import { describe, expect, it } from 'vitest'
import { type FireInput, newGun, tickGun, tryFire } from '../src/gun'
import { Rng } from '../src/rng'

// Row 1.147, in-game guns, source-derived. ReGameDLL_CS wpn_m4a1.cpp:205-227 (CM4A1::M4A1Fire
// branch order: velocity.Length2D() > 0 -> move; else not FL_ONGROUND -> air; else FL_DUCKING ->
// duck; else stand) and weapons.cpp:788-809 (stock #else KickBack):
//   shot 1 kickUp = up_base; shot n>1 kickUp = n*up_modifier + up_base; punch.x -= kickUp, clamp -up_max.
// Tuples (up_base, lat_base, up_mod, lat_mod, up_max, lat_max, dir_change), written from the source:
const M4A1: Record<string, [number, number, number, number, number, number, number]> = {
  move: [1.0, 0.45, 0.28, 0.045, 3.75, 3.0, 7],
  air: [1.2, 0.5, 0.23, 0.15, 5.5, 3.5, 6],
  duck: [0.6, 0.3, 0.2, 0.0125, 3.25, 2.0, 7],
  stand: [0.65, 0.35, 0.25, 0.015, 3.5, 2.25, 7],
}
const OPTS: Record<string, Partial<FireInput>> = {
  move: { speed2d: 240 },
  air: { onGround: false },
  duck: { ducked: true },
  stand: {},
}
const fire = (g: ReturnType<typeof newGun>, tick: number, o: Partial<FireInput>) =>
  tryFire(g, {
    tick,
    seed: 0,
    speed2d: 0,
    onGround: true,
    ducked: false,
    yaw: 0,
    pitch: 0,
    trigger: true,
    triggerEdge: true,
    rng: new Rng(1),
    ...o,
  })

describe('m4a1 KickBack branches (row 1.147, source)', () => {
  for (const branch of Object.keys(M4A1)) {
    it(`${branch}: first shots kick up_base + n*up_mod (shot 1: up_base)`, () => {
      const [upBase, , upMod, , upMax] = M4A1[branch] as number[] as [
        number,
        number,
        number,
        number,
        number,
      ]
      const g = newGun('m4a1')
      const deltas: number[] = []
      let shots = 0
      for (let t = 1000; shots < 3 && t < 100000; t++) {
        tickGun(g, t)
        const pre = g.punchPitch
        if (fire(g, t, OPTS[branch] as Partial<FireInput>)) {
          deltas.push(g.punchPitch - pre)
          shots++
        }
      }
      // The replica stores pitch punch as positive-up (source punchangle.x is negative-up), so the
      // delta equals +kick while the accumulated punch stays under up_max (no clamp, no decay at 1 tick).
      let acc = 0
      for (let n = 1; n <= 3; n++) {
        const kick = n === 1 ? upBase : n * upMod + upBase
        if (acc + kick < upMax) expect(deltas[n - 1] as number).toBeCloseTo(kick, 4)
        acc += deltas[n - 1] as number
      }
    })
  }
})

// Stock binary (not REGAMEDLL_ADD): wpn_usp.cpp:245 and wpn_awp.cpp:195 do `punchangle.x -= 2.0f` per
// shot (additive, no lateral, no KickBack); wpn_glock18.cpp has no punch line at all (the KickBack(0..)
// call is REGAMEDLL_ADD only, a dummy). The replica stores punch positive-up.
describe('usp / awp / glock18 punch (row 1.147, source)', () => {
  for (const [id, kick] of [
    ['usp', 2.0],
    ['awp', 2.0],
    ['glock18', 0],
  ] as [string, number][]) {
    it(`${id}: ${kick} per shot, no lateral`, () => {
      const g = newGun(id)
      let shots = 0
      for (let t = 1000; shots < 3 && t < 100000; t++) {
        tickGun(g, t)
        const pre = g.punchPitch
        if (fire(g, t, {})) {
          expect(g.punchPitch - pre).toBeCloseTo(kick, 6)
          expect(g.punchYaw).toBe(0)
          shots++
        }
      }
      expect(shots).toBe(3)
    })
  }
})
