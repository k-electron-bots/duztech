import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Wall-slide + step-up differentials on aim_duztec (DUZ_SETPOS, scripted input, source-built
// reference dll oracle on the reference engine). wallslide: yaw -45 into the y=-432 wall -> lateral velocity
// clipped away, slide east while climbing the 16u staircase, corner onto the x=-2016 wall, slide
// south at ~201 u/s. stepup: yaw 0 east from the lower floor, up four 16u steps (step-height path),
// blocked dead by the 28u face at x=-2017 (over STEP_HEIGHT, no climb). The oracle origin is the
// hull centre (feet + 36). in.csv rows: forward,side,up,buttons,pitch,yaw,msec.
// Both traces cross an armoury_entity M4A1 on the upper platform (origin ~(-2051,-720,0) for
// stepup, (-2048,-480,0) for wallslide). The touch is the engine abs-box overlap: CArmoury's
// SetObjectCollisionBox is origin + (-16,-16,0)..(16,16,16) (weapons.cpp:2847, the fixes flag),
// the player box the hull +-16 plus the 1u touch epsilon, reach 33 on both axes - x measured
// both ways in these fixtures [32.78, 33.70), y/z source-only [R source, x binary]. The sim's
// old +-28 point box fired 2 frames late (fixed in the armoury-touch commit). Geometry, the
// pickup ladder (240/230.4/230.0) and the post-pickup speed pin all match exactly.
const TOL_XY = 1e-2
const TOL_Z = 5e-3
const TOL_V = 1e-3
const FL_ONGROUND = 512
const CSWID: Record<string, number> = { glock18: 17, m4a1: 22, knife: 29, usp: 16 }

function load(name: string) {
  const dir = new URL('./fixtures/oracle/', import.meta.url)
  const rd = (f: string) =>
    readFileSync(new URL(f, dir), 'utf8')
      .trim()
      .split('\n')
      .map((l) => l.split(',').map(Number))
  const header = readFileSync(new URL(`${name}.out.csv`, dir), 'utf8')
    .split('\n')[0]
    .split(',')
  return {
    inp: rd(`${name}.in.csv`),
    out: rd(`${name}.out.csv`).slice(1),
    col: (n: string) => header.indexOf(n),
  }
}

function run(name: string, setpos: [number, number, number]) {
  const { inp, out, col } = load(name)
  const g = new Game(loadArena(), 1)
  g.awaitingStart = false
  const p = g.addPlayer(1, 'p', 'T')
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  // Start at the DUZ_SETPOS coordinates (oracle row 0 is already post-frame-0), feet = origin - 36.
  p.move.pos = [setpos[0], setpos[1], setpos[2] - 36]
  p.move.vel = [0, 0, 0]
  p.move.onGround = true
  const divs: { frame: number; field: string; sim: number; oracle: number }[] = []
  const seen = new Set<string>()
  for (let i = 0; i < out.length; i++) {
    const row = inp[i]
    p.input = {
      cmd: {
        forward: Math.max(-1, Math.min(1, row[0] / 400)),
        side: Math.max(-1, Math.min(1, row[1] / 400)),
        jump: false,
        duck: false,
        walk: false,
        yaw: row[5],
        pitch: row[4],
      },
      fire: false,
      reload: false,
      scope: false,
      slot: 0,
      viewTick: g.tick,
    }
    g.step()
    const o = out[i]
    const checks: [string, number, number, number][] = [
      ['pos.x', p.move.pos[0], o[col('ox')], TOL_XY],
      ['pos.y', p.move.pos[1], o[col('oy')], TOL_XY],
      ['pos.z', p.move.pos[2] + (p.move.ducking ? 18 : 36), o[col('oz')], TOL_Z],
      ['vel.x', p.move.vel[0], o[col('vx')], TOL_V],
      ['vel.y', p.move.vel[1], o[col('vy')], TOL_V],
      ['vel.z', p.move.vel[2], o[col('vz')], TOL_V],
      ['health', p.health, o[col('health')], 0],
      [
        'wid',
        CSWID[p.guns[p.slot]?.weaponId ?? ''] ?? (p.guns[p.slot] ? -2 : -1),
        o[col('wid')],
        0,
      ],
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

describe('sim Game vs reference dll oracle: aim_duztec wall-slide and step-up', () => {
  it('wall-slide: diagonal impact, velocity clip, slide + staircase, corner slide', () => {
    const divs = run('wallslide', [-2240, -416, -27.9688])
    for (const d of divs)
      console.log(`  wallslide frame ${d.frame} ${d.field}: sim ${d.sim} vs oracle ${d.oracle}`)
    expect(divs).toEqual([])
  })
  it('step-up: four 16u steps climbed at speed, dead stop at the 28u face', () => {
    const divs = run('stepup', [-2240, -700, -27.9688])
    for (const d of divs)
      console.log(`  stepup frame ${d.frame} ${d.field}: sim ${d.sim} vs oracle ${d.oracle}`)
    expect(divs).toEqual([])
  })
})
