import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer, type UserCmd } from '../src/movement'

// PR C harness check against a real oracle: the replica stepped ONCE per reference command with dt = that command's msec (the way a stock bot's
// PLAYER_RUN_MOVE runs, bot.cpp ExecuteCommand:257-287), against the rig rows of the same commands (fixtures/oracle/cadence, row i = state after
// command i, compared at the same command, no interpolation). The rig server frame stays ~10.4 ms, so this measures how pmove uses cmd.msec.
// A priori bar (judge): 0.5 u and 0.5 u/s per case, or the existing pm parity tolerances if tighter. airstrafe: the committed captures (msec 4-33) start on the old geometry and land on a 32 u ledge at 1000 ms (frame 100 of the 10 ms control, the arena has none), so they are scored to 990 ms by that geometry event, not by a first miss; the recapture (msec 40, 50, arena start, flat floor, the jump lands back at the start height) is scored on every row. The log line prints rows scored and excluded.
const IN_JUMP = 2
const IN_DUCK = 4
const START = -27.9688 - 36
const X0 = -2499.99
const Y0 = -987.99
function rd(f: string): number[][] {
  return readFileSync(new URL(`./fixtures/oracle/cadence/${f}`, import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .map((l) => l.split(',').map(Number))
}
function run(script: string, msec: number, untilMs: number, forceDt?: number) {
  const bsp = loadArena().bsp
  const inp = rd(`${script}-${msec}.in.csv`)
  const raw = readFileSync(
    new URL(`./fixtures/oracle/cadence/${script}-${msec}.out.csv`, import.meta.url),
    'utf8',
  )
    .trim()
    .split('\n')
  const header = (raw[0] as string).split(',')
  const out = raw.slice(1).map((l) => l.split(',').map(Number))
  const col = (n: string) => header.indexOf(n)
  const [OX, OY, OZ, VX, VY, VZ, FL] = ['ox', 'oy', 'oz', 'vx', 'vy', 'vz', 'flags'].map(
    col,
  ) as number[] as [number, number, number, number, number, number, number]
  const o0 = out[0] as number[]
  const m = newPlayerMove([X0, Y0, START], 0)
  let t = 0
  let maxXY = 0
  let maxV = 0
  let maxZ = 0
  let endXY = 0
  let endV = 0
  let rows = 0
  let flagMiss = 0
  let firstFlagMiss = -1
  for (let i = 0; i < Math.min(inp.length, out.length); i++) {
    const c = inp[i] as number[]
    t += c[6] as number
    if (t > untilMs) break
    const cmd: UserCmd = {
      forward: Math.max(-1, Math.min(1, (c[0] as number) / 400)),
      side: Math.max(-1, Math.min(1, (c[1] as number) / 400)),
      jump: ((c[3] as number) & IN_JUMP) !== 0,
      duck: ((c[3] as number) & IN_DUCK) !== 0,
      walk: false,
      yaw: c[5] as number,
      pitch: 0,
    }
    stepPlayer(bsp, m, cmd, 250, forceDt ?? (c[6] as number) / 1000)
    const o = out[i] as number[]
    const refDuck = ((o[FL] as number) & 16384) !== 0
    const dv = Math.max(
      Math.abs(m.vel[0] - (o[VX] as number)),
      Math.abs(m.vel[1] - (o[VY] as number)),
      Math.abs(m.vel[2] - (o[VZ] as number)),
    )
    const dxy = Math.max(
      Math.abs(m.pos[0] - X0 - ((o[OX] as number) - (o0[OX] as number))),
      Math.abs(m.pos[1] - Y0 - ((o[OY] as number) - (o0[OY] as number))),
    )
    const refZ = (o[OZ] as number) - (refDuck ? 18 : 36) - ((o0[OZ] as number) - 36)
    const dz = Math.abs(m.pos[2] - START - refZ)
    if (m.ducked !== refDuck) {
      flagMiss++
      if (firstFlagMiss < 0) firstFlagMiss = i
    }
    maxXY = Math.max(maxXY, dxy)
    maxV = Math.max(maxV, dv)
    maxZ = Math.max(maxZ, dz)
    endXY = dxy
    endV = dv
    rows++
  }
  return {
    rows,
    flagMiss,
    firstFlagMiss,
    total: Math.min(inp.length, out.length),
    maxXY,
    maxV,
    maxZ,
    endXY,
    endV,
  }
}
const SCRIPTS: [string, number][] = [
  ['accel', 2990],
  ['decel', 2900],
  ['duckwalk', 2000],
  ['airstrafe', 990],
  ['jumpduck', 5020],
]
describe('replica stepped once per command with dt = msec, against the rig rows', () => {
  for (const [script, until] of SCRIPTS) {
    for (const msec of [10, 33, 16, 11, 7, 4, 40, 50]) {
      // Pinned recapture (#772, constant wid 17, 250 u/s): accel-50 and decel-50 are exact; the earlier misses were weapon switches in the capture.
      it(`${script} @ msec ${msec}`, () => {
        const r = run(
          script,
          msec,
          script === 'airstrafe' && msec >= 40 ? Number.POSITIVE_INFINITY : until,
        )
        console.log(
          `NATIVEDT ${script} msec=${msec} rows=${r.rows}/${r.total} excluded=${r.total - r.rows} maxXY=${r.maxXY.toFixed(3)} maxV=${r.maxV.toFixed(3)} maxZ=${r.maxZ.toFixed(3)} endXY=${r.endXY.toFixed(3)} endV=${r.endV.toFixed(3)}`,
        )
        expect(r.rows).toBeGreaterThan(15)
        if (script === 'airstrafe' && msec >= 40) expect(r.rows).toBe(r.total)
        expect(r.maxXY).toBeLessThan(0.5)
        expect(r.maxV).toBeLessThan(0.5)
        expect(r.maxZ).toBeLessThan(0.5)
        // FL_DUCKING scored EXACT per row (the position bars above cannot see a one-row flag shift on the ground: the feet stay put until the release).
        if (script === 'duckwalk' || script === 'jumpduck') expect(r.flagMiss).toBe(0)
      })
    }
  }
})

describe('discrimination control: the harness fails when the step length is wrong', () => {
  it('accel @ msec 50 stepped with the default 10 ms exceeds the bar', () => {
    const r = run('accel', 50, 2990, 0.01)
    expect(Math.max(r.maxXY, r.maxV)).toBeGreaterThan(0.5)
  })
})
