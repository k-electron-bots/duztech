import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Spawn-drop differential: the oracle bot is teleported (DUZ_SETPOS) over the aim_duztec plateau and
// over the pit and free-falls with zero input; each trace is replayed frame by frame in the sim Game.
// The oracle origin is the hull centre (feet + 36 standing), so feet start 36 below the row-0 origin.
// in.csv rows: forward,side,up,buttons,pitch,yaw,msec (all zero here). No guns: movement/health only.
const TOL_XY = 1e-2
const TOL_Z = 5e-3
const TOL_V = 1e-3
const FL_ONGROUND = 512

function loadOut(name: string) {
  const dir = new URL('./fixtures/oracle/', import.meta.url)
  const header = readFileSync(new URL(`${name}.out.csv`, dir), 'utf8')
    .split('\n')[0]
    .split(',')
  const rows = readFileSync(new URL(`${name}.out.csv`, dir), 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((l) => l.split(',').map(Number))
  return { rows, col: (n: string) => header.indexOf(n) }
}

function runDrop(fixture: string) {
  const { rows, col } = loadOut(fixture)
  const g = new Game(loadArena(), 1)
  g.awaitingStart = false
  const p = g.addPlayer(1, 'p', 'T')
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  const o0 = rows[0]
  p.move.pos = [o0[col('ox')], o0[col('oy')], o0[col('oz')] + 0.04 - 36] // DUZ_SETPOS origin -> feet; row 0 is post-frame-0 (half gravity -0.04)
  p.move.vel = [0, 0, 0]
  p.move.onGround = false
  const divs: { frame: number; field: string; sim: number; oracle: number }[] = []
  const seen = new Set<string>()
  for (let i = 0; i < rows.length; i++) {
    p.input = {
      cmd: { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: 0 },
      fire: false,
      reload: false,
      scope: false,
      slot: 0,
      viewTick: g.tick,
    }
    g.step()
    const o = rows[i]
    const checks: [string, number, number, number][] = [
      ['pos.x', p.move.pos[0], o[col('ox')], TOL_XY],
      ['pos.y', p.move.pos[1], o[col('oy')], TOL_XY],
      ['pos.z', p.move.pos[2] + (p.move.ducking ? 18 : 36), o[col('oz')], TOL_Z],
      ['vel.x', p.move.vel[0], o[col('vx')], TOL_V],
      ['vel.y', p.move.vel[1], o[col('vy')], TOL_V],
      ['vel.z', p.move.vel[2], o[col('vz')], TOL_V],
      ['health', p.health, o[col('health')], 0],
      ['flags', p.move.onGround ? FL_ONGROUND : 0, o[col('flags')] & FL_ONGROUND, 0],
    ]
    for (const [field, sim, oracle, tol] of checks) {
      if (Math.abs(sim - oracle) > tol && !seen.has(field)) {
        seen.add(field)
        divs.push({ frame: i, field, sim, oracle })
      }
    }
  }
  return divs
}

describe('sim Game vs reference dll oracle: spawn drops on aim_duztec (DUZ_SETPOS free fall)', () => {
  it('plateau drop matches frame by frame', () => {
    const divs = runDrop('mapdrop-plateau')
    for (const d of divs)
      console.log(`  plateau frame ${d.frame} ${d.field}: sim ${d.sim} vs oracle ${d.oracle}`)
    expect(divs).toEqual([])
  })
  it('pit drop matches frame by frame', () => {
    const divs = runDrop('mapdrop-pit')
    for (const d of divs)
      console.log(`  pit frame ${d.frame} ${d.field}: sim ${d.sim} vs oracle ${d.oracle}`)
    expect(divs).toEqual([])
  })
})
