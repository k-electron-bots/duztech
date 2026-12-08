import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'

// PR C harness check, step-up and wall-slide: the whole Game stepped once per rig command with that command's msec as the step length (the way
// a stock bot's PLAYER_RUN_MOVE runs, bot.cpp ExecuteCommand:257-287), against the rig rows of the same commands (fixtures/oracle/cadence,
// row i = state after command i). Both traces cross the armoury M4A1 pickup (see wallstep-oracle.test.ts), so the speed ladder is exercised
// too. The rig server frame stays ~10.4 ms: this measures how pmove uses cmd.msec, not a 40 ms server frame.
// A priori bar (judge): 0.5 u and 0.5 u/s. wallslide-40 and wallslide-50 are only comparable to the wallslide-10 captured with them
// (the committed wallslide.out.csv does not reproduce from about row 100, README); the wallslide-10 re-capture itself departs from the committed run within the first 20 rows (3 u, 34 u/s, open ledger row), so it is not used as a control here; stepup-10 is (exact).
const BAR = 0.5
function run(name: string, msec: number, setpos: [number, number, number]) {
  const dir = new URL('./fixtures/oracle/cadence/', import.meta.url)
  const rd = (f: string) =>
    readFileSync(new URL(f, dir), 'utf8')
      .trim()
      .split('\n')
      .map((l) => l.split(',').map(Number))
  const header = (
    readFileSync(new URL(`${name}-${msec}.out.csv`, dir), 'utf8').split('\n')[0] as string
  ).split(',')
  const col = (n: string) => header.indexOf(n)
  const inp = rd(`${name}-${msec}.in.csv`)
  const out = rd(`${name}-${msec}.out.csv`).slice(1)
  const g = new Game(loadArena(), 1)
  g.awaitingStart = false
  const p = g.addPlayer(1, 'p', 'T')
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  p.move.pos = [setpos[0], setpos[1], setpos[2] - 36]
  p.move.vel = [0, 0, 0]
  p.move.onGround = true
  let maxP = 0
  let maxV = 0
  let rows = 0
  for (let i = 0; i < out.length; i++) {
    const row = inp[i] as number[]
    p.input = {
      cmd: {
        forward: Math.max(-1, Math.min(1, (row[0] as number) / 400)),
        side: Math.max(-1, Math.min(1, (row[1] as number) / 400)),
        jump: false,
        duck: false,
        walk: false,
        yaw: row[5] as number,
        pitch: row[4] as number,
      },
      fire: false,
      reload: false,
      scope: false,
      slot: 0,
      viewTick: g.tick,
      dt: msec === 10 ? undefined : msec / 1000,
    }
    g.step()
    const o = out[i] as number[]
    maxP = Math.max(
      maxP,
      Math.abs(p.move.pos[0] - (o[col('ox')] as number)),
      Math.abs(p.move.pos[1] - (o[col('oy')] as number)),
      Math.abs(p.move.pos[2] + (p.move.ducking ? 18 : 36) - (o[col('oz')] as number)),
    )
    maxV = Math.max(
      maxV,
      Math.abs(p.move.vel[0] - (o[col('vx')] as number)),
      Math.abs(p.move.vel[1] - (o[col('vy')] as number)),
      Math.abs(p.move.vel[2] - (o[col('vz')] as number)),
    )
    rows++
  }
  return { rows, maxP, maxV }
}
describe('Game stepped once per command (dt = msec) vs the rig rows: step-up and wall-slide', () => {
  const cases: [string, [number, number, number]][] = [
    ['stepup', [-2240, -700, -27.9688]],
    ['wallslide', [-2240, -416, -27.9688]],
  ]
  for (const [name, at] of cases)
    for (const msec of name === 'wallslide' ? [40, 50] : [10, 40, 50]) {
      it(`${name} @ msec ${msec}`, () => {
        const r = run(name, msec, at)
        console.log(
          `STAIRWALL ${name} msec=${msec} rows=${r.rows} maxPos=${r.maxP.toFixed(3)} maxVel=${r.maxV.toFixed(3)}`,
        )
        expect(r.rows).toBeGreaterThan(50)
        expect(r.maxP).toBeLessThan(BAR)
        expect(r.maxV).toBeLessThan(BAR)
      })
    }
})
