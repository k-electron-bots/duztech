import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { deployGun, newGun, tickGun, tryFire } from '../src/gun'
import { Rng } from '../src/rng'

// Weapon differential test against the source-built reference dll (fixes+add-on flags, 5.30.0.1-dev) oracle on the
// reference engine; same rig as oracle-differential.test.ts (fixtures/oracle/README.md). The bot is
// given weapon_ak47 + ammo, the bot AI is stopped (bot_stop 1), and the trace adds per-row weapon state:
// ... flags,msec,acc,shots,clip,punchx,punchy,wid,nextattack,btn,canshoot,nextatk_plr.
// akfire: stand, fire held 100 rows (~7 shots), release, 250 idle rows (counter decay, accuracy reset).
// kick: stand / moving / ducked / airborne fire phases (6 shots each) for the KickBack stance branches.
//
// Time-base: the oracle's shots land within one rig row of the sim's (weapon timers run at
// exactly 0.01 s per frame; the ~10.3 ms frame wall time is a pure time-base artifact). The
// offset is per phase (stand: 1 row; move/duck/air: 0), so row-wise comparisons align each
// phase by its own first-shot rows; per-shot sequences are compared by shot index, not by row.
//
// RNG: the oracle's KickBack lateral direction flips come from the ENGINE RNG (RANDOM_LONG =
// g_engfuncs.pfnRandomLong, weapons.cpp:765), a global boot-seeded stream shared with physics/AI (in
// the reference engine fork seeded from time(NULL), pr_cmds.cpp:2479-2488; the retail engine is empirically deterministic
// per boot - identical flip events across two separate server boots). The sim cannot reproduce that
// stream, so RNG stream matching is NOT claimed: the flip events are read off the recorded oracle
// trace (sign of the lateral delta at each shot) and injected through a stub rng, and the resulting
// lateral trajectory is compared.
const FL_ONGROUND = 512
const FL_DUCKING = 16384

function load(name: string) {
  const dir = new URL('./fixtures/oracle/', import.meta.url)
  const rd = (f: string) =>
    readFileSync(new URL(f, dir), 'utf8')
      .trim()
      .split('\n')
      .map((l) => l.split(',').map(Number))
  const raw = readFileSync(new URL(`${name}.out.csv`, dir), 'utf8')
    .trim()
    .split('\n')
  const timeCol = (raw[0] as string).split(',').indexOf('time')
  // Frame k works with the capture's PRINTED time at row k-1 (command-start convention, judge ruling
  // 2026-12-07; the printed row times are post-frame). Row 0 has no predecessor; one grid step back.
  const times = raw.slice(1).map((l) => Number(l.split(',')[timeCol]))
  const t0 = (times[0] as number) - ((times[1] as number) - (times[0] as number))
  return { inp: rd(`${name}.in.csv`), out: rd(`${name}.out.csv`).slice(1), times, t0 }
}

// Shot indices at which the oracle's recorded lateral delta changes sign (a KickBack
// direction_change flip). punchangle decays between shots, but the kick applied at the shot row
// dominates the one-row decay, so the sign of punchy[r] - punchy[r-1] is the kick direction.
// The source flips m_iDirection AFTER applying the kick (weapons.cpp:765-768, as does the sim),
// so a sign change observed at shot s means the engine's roll happened at shot s-1: the
// returned set holds the rng-call indices to flip at (s-1).
function oracleFlips(out: number[][], shotRows: number[]): Set<number> {
  const flips = new Set<number>()
  let prevSign = 0
  for (let s = 0; s < shotRows.length; s++) {
    const r = shotRows[s]
    const d = out[r][18] - out[r - 1][18]
    const sign = d > 1e-9 ? 1 : d < -1e-9 ? -1 : prevSign
    if (s > 0 && sign !== 0 && prevSign !== 0 && sign !== prevSign) flips.add(s - 1)
    if (sign !== 0) prevSign = sign
  }
  return flips
}

// The sim consumes exactly one rng.next() per fired shot (kickBack's direction-change roll;
// tickGun/tryFire draw nothing else in these scenarios). The stub flips the lateral direction at
// exactly the oracle's recorded flip shots: 0 is below every weapon's flip threshold
// (1/(directionChange+1), >= 1/10 here) and 0.999 is above them all.
function flipRng(flipShots: Set<number>): Rng {
  const rng = new Rng(1)
  let shot = -1
  ;(rng as unknown as { next: () => number }).next = () => {
    shot++
    return flipShots.has(shot) ? 0 : 0.999
  }
  return rng
}

function run(name: string, rng?: Rng, initYawDir?: 1 | -1) {
  const { inp, out, times, t0 } = load(name)
  const g = newGun('ak47')
  deployGun(g, 0)
  // Lateral direction state: the source's m_iDirection is a zero-initialized BOOL (weapons.h:441), so the oracle's first lateral kick goes
  // negative; the sim's kickDir (per weapon instance) starts at -1 for the same reason, so no injection is needed (initYawDir is an override).
  if (initYawDir !== undefined) g.kickDir = initYawDir
  const simRng = rng ?? new Rng(1)
  // Sim: punch right after each shot. Oracle: punch at the row the shots counter increments.
  const simShots: [number, number][] = []
  const oraShots: [number, number][] = []
  const simAcc: number[] = []
  const oraAcc: number[] = []
  const simPunchByRow: number[] = []
  const oraPunchByRow: number[] = []
  const simLatByRow: number[] = []
  const oraLatByRow: number[] = []
  const oraShotsByRow: number[] = []
  const simShotsByRow: number[] = []
  const simShotRows: number[] = []
  const oraShotRows: number[] = []
  let prevFire = false
  for (let i = 0; i < out.length; i++) {
    const o = out[i]
    if (i > 0 && o[15] > out[i - 1][15]) {
      oraShots.push([-o[17], Math.abs(o[18])])
      oraAcc.push(o[14])
      oraShotRows.push(i)
    }
    const fire = (inp[i][3] & 1) !== 0
    tickGun(g, i, i > 0 ? (times[i - 1] as number) : t0, fire)
    const rays = tryFire(g, {
      tick: i,
      time: i > 0 ? (times[i - 1] as number) : t0,
      seed: 0,
      speed2d: Math.hypot(o[5], o[6]),
      onGround: (o[12] & FL_ONGROUND) !== 0,
      ducked: (o[12] & FL_DUCKING) !== 0,
      yaw: 0,
      pitch: 0,
      trigger: fire,
      triggerEdge: fire && !prevFire,
      rng: simRng,
    })
    if (rays) {
      simShots.push([g.punchPitch, Math.abs(g.punchYaw)])
      simAcc.push(g.acc)
      simShotRows.push(i)
    }
    prevFire = fire
    simPunchByRow.push(g.punchPitch)
    oraPunchByRow.push(-o[17])
    simLatByRow.push(g.punchYaw)
    oraLatByRow.push(o[18])
    oraShotsByRow.push(o[15])
    // + 0 normalizes -0: Math.ceil(0 - 1e-9) is -0, which Object.is distinguishes from the
    // oracle's integer 0.
    simShotsByRow.push(Math.ceil(g.shots - 1e-9) + 0)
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
    simShotRows,
    oraShotRows,
    simLatByRow,
    oraLatByRow,
  }
}

describe('sim gun vs reference dll oracle, AK-47 (recorded traces)', () => {
  it('KickBack stand/move: first-shot kick, sustained-fire caps, aligned trajectory', () => {
    const pre = load('kick')
    const oraRows: number[] = []
    for (let i = 1; i < pre.out.length; i++)
      if (pre.out[i][15] > pre.out[i - 1][15]) oraRows.push(i)
    const flips = oracleFlips(pre.out, oraRows)
    const initDir: 1 | -1 = pre.out[oraRows[0]][18] < 0 ? -1 : 1
    const r = run('kick', flipRng(flips), initDir)
    // Six shots in each of four phases, 24 in total.
    expect(r.oraShots.length).toBe(24)
    expect(r.simShots.length).toBe(24)
    // First shot of the stand and move phases is punch-free (kick only): exact against the
    // tuple up/lateral base.
    for (const p of [0, 6]) {
      expect(r.simShots[p][0]).toBeCloseTo(r.oraShots[p][0], 2)
      expect(r.simShots[p][1]).toBeCloseTo(r.oraShots[p][1], 2)
    }
    // Sustained fire pins the per-stance pitch cap: stand 5.75, move 6.5.
    const phaseMax = (a: [number, number][], s: number) =>
      Math.max(...a.slice(s, s + 6).map((x) => x[0]))
    for (const p of [0, 6]) {
      expect(phaseMax(r.simShots, p)).toBeCloseTo(phaseMax(r.oraShots, p), 1)
    }
    // Lateral, per shot, signed, aligned by shot index (handles the per-phase time-base
    // offset): matches with the oracle's flip events injected (no RNG stream matching claimed).
    for (let s = 0; s < 12; s++) {
      expect(r.simLatByRow[r.simShotRows[s]]).toBeCloseTo(r.oraLatByRow[r.oraShotRows[s]], 2)
    }
    // Row-wise pitch and lateral trajectories over the stand+move span. The rig time-base
    // offset is per phase (stand: oracle 1 row behind the sim; move: 0), so each phase is
    // aligned by its own first-shot rows before the per-row bound.
    let worstPitch = 0
    let worstLat = 0
    for (const p of [0, 6]) {
      const offset = r.oraShotRows[p] - r.simShotRows[p]
      for (let i = r.simShotRows[p]; i <= r.simShotRows[p + 5]; i++) {
        worstPitch = Math.max(
          worstPitch,
          Math.abs(r.simPunchByRow[i] - r.oraPunchByRow[i + offset]),
        )
        worstLat = Math.max(worstLat, Math.abs(r.simLatByRow[i] - r.oraLatByRow[i + offset]))
      }
    }
    // Post-alignment the trajectories are effectively exact (worst observed diff 0.0001, all
    // four phases); the bound stays two orders of magnitude above that.
    expect(worstPitch).toBeLessThan(0.05)
    expect(worstLat).toBeLessThan(0.05)
  })

  it('KickBack duck/air: first-shot kick, sustained-fire caps, flip-injected lateral', () => {
    const pre = load('kick')
    const oraRows: number[] = []
    for (let i = 1; i < pre.out.length; i++)
      if (pre.out[i][15] > pre.out[i - 1][15]) oraRows.push(i)
    const flips = oracleFlips(pre.out, oraRows)
    const initDir: 1 | -1 = pre.out[oraRows[0]][18] < 0 ? -1 : 1
    const r = run('kick', flipRng(flips), initDir)
    expect(r.oraShots.length).toBe(24)
    expect(r.simShots.length).toBe(24)
    // First shot of the duck and air phases: exact against the tuple up/lateral base.
    for (const p of [12, 18]) {
      expect(r.simShots[p][0]).toBeCloseTo(r.oraShots[p][0], 2)
      expect(r.simShots[p][1]).toBeCloseTo(r.oraShots[p][1], 2)
    }
    // Sustained fire pins the per-stance pitch cap: duck 5.5 (uncapped here), air 9.
    const phaseMax = (a: [number, number][], s: number) =>
      Math.max(...a.slice(s, s + 6).map((x) => x[0]))
    for (const p of [12, 18]) {
      expect(phaseMax(r.simShots, p)).toBeCloseTo(phaseMax(r.oraShots, p), 1)
    }
    // Lateral, per shot, signed, aligned by shot index, oracle flip events injected (m_iDirection
    // persists across stances, so the same flip stream covers duck dc=9 and air dc=5).
    for (let s = 12; s < 24; s++) {
      expect(r.simLatByRow[r.simShotRows[s]]).toBeCloseTo(r.oraLatByRow[r.oraShotRows[s]], 2)
    }
    // Row-wise pitch and lateral trajectories over the duck+air span, each phase aligned by its
    // own first-shot rows (same per-phase time-base offset handling as stand/move).
    let worstPitch = 0
    let worstLat = 0
    for (const p of [12, 18]) {
      const offset = r.oraShotRows[p] - r.simShotRows[p]
      for (let i = r.simShotRows[p]; i <= r.simShotRows[p + 5]; i++) {
        worstPitch = Math.max(
          worstPitch,
          Math.abs(r.simPunchByRow[i] - r.oraPunchByRow[i + offset]),
        )
        worstLat = Math.max(worstLat, Math.abs(r.simLatByRow[i] - r.oraLatByRow[i + offset]))
      }
    }
    expect(worstPitch).toBeLessThan(0.05)
    expect(worstLat).toBeLessThan(0.05)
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
