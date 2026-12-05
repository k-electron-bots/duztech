import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { deployGun, newGun, tickGun, tryFire } from '../src/gun'
import { Rng } from '../src/rng'

// Weapon differential test against the source-built ReGameDLL (FIXES+ADD, 5.30.0.1-dev) oracle on the
// retail HLDS engine; same rig as oracle-differential.test.ts (fixtures/oracle/README.md). The bot is
// given weapon_ak47 + ammo, the bot AI is stopped (bot_stop 1), and the trace adds per-row weapon state:
// ... flags,msec,acc,shots,clip,punchx,punchy,wid,nextattack,btn,canshoot,nextatk_plr.
// akfire: stand, fire held 100 rows (~7 shots), release, 250 idle rows (counter decay, accuracy reset).
// kick: stand / moving / ducked / airborne fire phases (6 shots each) for the KickBack stance branches.
// The oracle fires its first shot one rig row after the sim's first shot (weapon timers run at exactly
// 0.01 s per frame; the ~10.3 ms frame wall time is a pure time-base artifact), so per-shot sequences are
// compared by shot index, not by row.
const FL_ONGROUND = 512
const FL_DUCKING = 16384

function load(name: string) {
  const dir = new URL('./fixtures/oracle/', import.meta.url)
  const rd = (f: string) =>
    readFileSync(new URL(f, dir), 'utf8')
      .trim()
      .split('\n')
      .map((l) => l.split(',').map(Number))
  return { inp: rd(`${name}.in.csv`), out: rd(`${name}.out.csv`).slice(1) }
}

function run(name: string) {
  const { inp, out } = load(name)
  const g = newGun('ak47')
  deployGun(g, 0)
  const rng = new Rng(1)
  // Sim: punch right after each shot. Oracle: punch at the row the shots counter increments.
  const simShots: [number, number][] = []
  const oraShots: [number, number][] = []
  const simAcc: number[] = []
  const oraAcc: number[] = []
  const simPunchByRow: number[] = []
  const oraPunchByRow: number[] = []
  const oraShotsByRow: number[] = []
  const simShotsByRow: number[] = []
  let prevFire = false
  for (let i = 0; i < out.length; i++) {
    const o = out[i]
    if (i > 0 && o[15] > out[i - 1][15]) {
      oraShots.push([-o[17], Math.abs(o[18])])
      oraAcc.push(o[14])
    }
    const fire = (inp[i][3] & 1) !== 0
    tickGun(g, i)
    const rays = tryFire(g, {
      tick: i,
      seed: 0,
      speed2d: Math.hypot(o[5], o[6]),
      onGround: (o[12] & FL_ONGROUND) !== 0,
      ducked: (o[12] & FL_DUCKING) !== 0,
      yaw: 0,
      pitch: 0,
      trigger: fire,
      triggerEdge: fire && !prevFire,
      rng,
    })
    if (rays) {
      simShots.push([g.punchPitch, Math.abs(g.punchYaw)])
      simAcc.push(g.acc)
    }
    prevFire = fire
    simPunchByRow.push(g.punchPitch)
    oraPunchByRow.push(-o[17])
    oraShotsByRow.push(o[15])
    simShotsByRow.push(Math.ceil(g.shots - 1e-9))
  }
  return {
    g,
    inp,
    out,
    simShots,
    oraShots,
    simAcc,
    oraAcc,
    simPunchByRow,
    oraPunchByRow,
    oraShotsByRow,
    simShotsByRow,
  }
}

describe('sim gun vs ReGameDLL oracle, AK-47 (recorded traces)', () => {
  it('KickBack per stance: first-shot kick and sustained-fire caps (stand, move, duck, air)', () => {
    const r = run('kick')
    // Six shots in each of four phases, 24 in total.
    expect(r.oraShots.length).toBe(24)
    expect(r.simShots.length).toBe(24)
    // First shot of each phase is punch-free (kick only): exact against the tuple up/lateral base.
    for (const p of [0, 6, 12, 18]) {
      expect(r.simShots[p][0]).toBeCloseTo(r.oraShots[p][0], 2)
      expect(r.simShots[p][1]).toBeCloseTo(r.oraShots[p][1], 2)
    }
    // Sustained fire pins the per-stance pitch cap: stand 5.75, move 6.5, duck 5.5 (uncapped here), air 9.
    const phaseMax = (a: [number, number][], s: number) =>
      Math.max(...a.slice(s, s + 6).map((x) => x[0]))
    for (const p of [0, 6, 12, 18]) {
      expect(phaseMax(r.simShots, p)).toBeCloseTo(phaseMax(r.oraShots, p), 1)
    }
    // Full pitch trajectory, loose bound: same kicks, same shared decay; the rig row offset drifts <= ~0.2.
    let worst = 0
    for (let i = 0; i < r.out.length; i++)
      worst = Math.max(worst, Math.abs(r.simPunchByRow[i] - r.oraPunchByRow[i]))
    expect(worst).toBeLessThan(0.3)
  })

  it('accuracy ladder after each shot (FIXES float n^3/200 + 0.35, cap 1.25)', () => {
    const r = run('akfire')
    expect(r.oraAcc.slice(0, 6)).toEqual([0.355, 0.39, 0.485, 0.67, 0.975, 1.25])
    for (let s = 0; s < 6; s++) expect(r.simAcc[s]).toBeCloseTo(r.oraAcc[s], 3)
  })

  it('shots-fired decay: integer counter, one step per 0.0225 s (3 frames), 0.4 s hold from release', () => {
    const r = run('akfire')
    // Oracle: fire released at row 140, first step at 179, counter reaches 0 at row 197.
    const oraZero = r.oraShotsByRow.findIndex((s, i) => i > 150 && s === 0)
    expect(oraZero).toBe(197)
    const simZero = r.simShotsByRow.findIndex((s, i) => i > 150 && s === 0)
    expect(Math.abs(simZero - oraZero)).toBeLessThanOrEqual(2)
    // Per-row counter parity through the decay window (integer steps, not fractional drift).
    for (let i = 176; i <= oraZero; i++) expect(r.simShotsByRow[i]).toBe(r.oraShotsByRow[i])
  })

  it('accuracy resets to base 0.2 when the decayed counter hits 0 (FIXES branch)', () => {
    const r = run('akfire')
    expect(r.out[197][14]).toBe(0.2)
    expect(r.g.acc).toBeCloseTo(0.2, 3)
  })
})
