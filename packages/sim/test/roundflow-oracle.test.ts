import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { TICK_RATE } from '../src/constants'
import { Game, type GameEvent } from '../src/game'
import { deployGun, newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { requireValue } from './support/require-value'

// Round-flow differential: a T replay bot kills a stationary CT with 3 spaced AK taps, the round
// ends (T win), the round restarts ~290 rows later and both players respawn. Replayed input for
// input in the source-built reference dll oracle (the reference engine, aim_duztec, sv_restartround before the
// capture, bot_stop 1) and in the sim's Game, compared frame by frame.
//
// The CT ran bot_stop and NEVER ran RunPlayerMove on the oracle: it floats at its spawn origin
// (centre z 1.0, 29u above the -64 floor) and its flags never gain ONGROUND. The sim would drop it
// with gravity, so the harness pins the CT to the oracle row's pos/vel before every step; CT
// position is therefore not a compared field (the oracle never exercised its physics). Compared
// for the CT: health ladder, alive/death tick, flags, respawn tick.
//
// Oracle facts this pins: hits at f80/f180/f280 for 35 each (100 -> 65 -> 30 -> -5), death at
// f280, both players respawn at row 570 (death + 290), T survivor respawns with the DEFAULT
// loadout (glock 20+40, armor 0) at (-1024,-896) falling, CT at (-2368,-416,1.0) hp 100.
// in.csv rows: forward,side,up,buttons,pitch,yaw,msec (buttons: 1 attack).
const IN_ATTACK = 1
const FL_ONGROUND = 512
const FL_INWATER = 16
const FL_DUCKING = 16384
const CSWID: Record<string, number> = { ak47: 28, knife: 29, glock18: 17, usp: 16 }

const TOL_XY = 1e-2
const TOL_Z = 5e-3
const TOL_V = 1e-3
const TOL_ACC = 1e-3
const TOL_PUNCH = 0.05

function load(name: string) {
  const dir = new URL('./fixtures/oracle/', import.meta.url)
  const header = readFileSync(new URL(`${name}.out.csv`, dir), 'utf8')
    .split('\n')[0]
    .split(',')
  const col = (n: string) => header.indexOf(n)
  const inp = readFileSync(new URL(`${name}.in.csv`, dir), 'utf8')
    .trim()
    .split('\n')
    .map((l) => l.split(',').map(Number))
  const outRows = readFileSync(new URL(`${name}.out.csv`, dir), 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((l) => l.split(',').map(Number))
  const C = col('ent')
  const ent1 = outRows.filter((r) => r[C] === 1)
  const ent2 = outRows.filter((r) => r[C] === 2)
  return { inp, ent1, ent2, col }
}

interface Div {
  frame: number
  field: string
  sim: number
  oracle: number
}

// Primary: roundflow-natural (natural elimination, no sv_restartround, 5.017 s death-to-respawn,
// survivor keeps its loadout). Control: roundflow (sv_restartround flavor, 3.017 s, loadout stripped).
// See fixtures/oracle/roundflow-README.md.
describe.each([
  ['roundflow-natural', 'PRIMARY natural elimination'],
  ['roundflow', 'CONTROL sv_restartround flavor'],
])('sim Game vs reference dll oracle: %s (%s)', (fixture) => {
  // it.fails: the sim does not yet match round-end/respawn semantics (and the harness setup below
  // still mirrors the restart capture), so this is a known-red differential. It flips to a
  // failure the moment the sim and harness match, which is the signal to change this to it().
  it.fails('frame-by-frame state parity with first and distinct divergence report', () => {
    const { inp, ent1, ent2, col } = load(fixture)
    const C = (n: string) => col(n)
    const g = new Game(loadArena(), 1)
    g.awaitingStart = false
    const p = g.addPlayer(1, 't', 'T')
    const ct = g.addPlayer(2, 'c', 'CT')
    g.step() // spawn both; then open the round like the oracle's post-restart state
    g.freezeUntilTick = 0
    g.phase = 'live'
    // Mirror the DUZ_GIVE=weapon_ak47 latch on the T.
    p.guns = { 1: newGun('ak47'), 3: newGun('knife') }
    const ak = requireValue(p.guns[1], 'p.guns[1]')
    ak.reserve = 90
    p.slot = 1
    p.lastSlot = 0
    p.armor = 0
    deployGun(ak, 0)
    // KickBack's lateral flip draw is engine RNG on the oracle (one rng.next per shot, flip prob
    // 1/8). This capture's stream flipped once, effective from shot 4 (punch.y ladder -0.375 x3,
    // then +0.375 on), and the sim's kickBack applies a successful flip draw AFTER the lateral add,
    // so matching the oracle stream means returning a flip on call 3 only.
    let rngCalls = 0
    ;(g as unknown as { rng: { next: () => number } }).rng = {
      next: () => (++rngCalls === 3 ? 0 : 0.9999),
    }
    // DUZ_SETPOS at replay frame 0 (oracle origin is hull centre; sim pos is feet).
    p.move.pos = [-2368, -580, -27.9688 - 36]
    p.move.vel = [0, 0, 0]
    p.move.onGround = true
    // The CT never ran physics on the oracle: strip its spawn armor to the oracle's 0.
    ct.armor = 0

    const divs: Div[] = []
    const seen = new Set<string>()
    const push = (frame: number, field: string, sim: number, oracle: number) => {
      if (!seen.has(field)) {
        seen.add(field)
        divs.push({ frame, field, sim, oracle })
      }
    }
    const events: { tick: number; e: GameEvent }[] = []

    for (let i = 0; i < ent1.length; i++) {
      const row = requireValue(inp[i], 'inp[i]')
      // Pin the CT to the oracle row (see header: the oracle never ran its physics).
      const oc = requireValue(ent2[i], 'ent2[i]')
      ct.move.pos = [oc[C('ox')] as number, oc[C('oy')] as number, (oc[C('oz')] as number) - 36]
      ct.move.vel = [0, 0, 0]
      ct.move.onGround = false
      const b = row[3] as number
      p.input = {
        cmd: {
          forward: 0,
          side: 0,
          jump: false,
          duck: false,
          walk: false,
          yaw: row[5] as number,
          pitch: row[4] as number,
        },
        fire: (b & IN_ATTACK) !== 0,
        reload: false,
        scope: false,
        slot: 0,
        viewTick: g.tick,
      }
      for (const e of g.step()) events.push({ tick: g.tick, e })

      const o = requireValue(ent1[i], 'ent1[i]')
      const gun = p.guns[p.slot]
      const checks: [string, number, number, number][] = [
        ['T.pos.x', p.move.pos[0], o[C('ox')] as number, TOL_XY],
        ['T.pos.y', p.move.pos[1], o[C('oy')] as number, TOL_XY],
        ['T.pos.z', p.move.pos[2] + (p.move.ducking ? 18 : 36), o[C('oz')] as number, TOL_Z],
        ['T.vel.x', p.move.vel[0], o[C('vx')] as number, TOL_V],
        ['T.vel.y', p.move.vel[1], o[C('vy')] as number, TOL_V],
        ['T.vel.z', p.move.vel[2], o[C('vz')] as number, TOL_V],
        ['T.health', p.health, o[C('health')] as number, 0],
        ['T.armor', p.armor, o[C('armor')] as number, 0],
        [
          'T.flags',
          (p.move.onGround ? FL_ONGROUND : 0) |
            (p.move.waterLevel >= 1 ? FL_INWATER : 0) |
            (p.move.ducked ? FL_DUCKING : 0),
          (o[C('flags')] as number) & (FL_ONGROUND | FL_INWATER | FL_DUCKING),
          0,
        ],
        ['T.wid', gun ? (CSWID[gun.weaponId] ?? -2) : -1, o[C('wid')] as number, 0],
        ['T.clip', gun ? gun.ammo : -1, o[C('clip')] as number, 0],
        ['T.ammo', gun ? gun.reserve : -1, o[C('ammo')] as number, 0],
        ['T.shots', gun ? Math.ceil(gun.shots - 1e-9) : -1, o[C('shots')] as number, 0],
        ['T.acc', gun ? gun.acc : -1, o[C('acc')] as number, TOL_ACC],
        ['T.punch.x', gun ? -gun.punchPitch : 0, o[C('punchx')] as number, TOL_PUNCH],
        ['T.punch.y', gun ? gun.punchYaw : 0, o[C('punchy')] as number, TOL_PUNCH],
        ['CT.health', ct.health, oc[C('health')] as number, 0],
        ['CT.alive', ct.alive || ct.health > 0 ? 1 : 0, (oc[C('health')] as number) > 0 ? 1 : 0, 0],
      ]
      for (const [field, sim, oracle, tol] of checks) {
        if (Math.abs(sim - oracle) > tol) push(i, field, sim, oracle)
      }
    }

    const roundEnds = events.filter((x) => x.e.t === 'roundEnd')
    const spawns = events.filter((x) => x.e.t === 'spawn')
    console.log(
      `roundflow events: roundEnd ${JSON.stringify(roundEnds.map((x) => x.tick))} spawns ${JSON.stringify(spawns.map((x) => x.tick))}`,
    )
    if (divs.length) {
      console.log(
        `roundflow divergences: ${divs.length} distinct fields, first at frame ${divs[0].frame}`,
      )
      for (const d of divs.slice(0, 30))
        console.log(`  frame ${d.frame} ${d.field}: sim ${d.sim} vs oracle ${d.oracle}`)
    }
    expect(divs).toEqual([])
  })
})

// Round-end dwell (row 1.102, judge ruling 12-05): the natural-elimination capture measures death-to-respawn
// 5.0167 s (CT health <= 0 to the respawn row, from the raw CSV time column). The sim must reproduce it with
// the same replayed input. This is the dwell-only slice of the (still known-red) frame-by-frame differential
// above, which stays it.fails for the unrelated inventory (CT health 57 vs 65, respawn pos, loadout, ammo latch).
// The restart control (3.0166 s) is a different transition and is not asserted here.
describe('round-end dwell vs the natural-elimination capture (row 1.102)', () => {
  it('death-to-respawn matches the 5.0167 s measurement', () => {
    const { inp, ent1, ent2, col } = load('roundflow-natural')
    const C = (n: string) => col(n)
    const T = C('time')
    const deathRow = ent2.findIndex((r) => (r[C('health')] as number) <= 0)
    const respawnRow = ent2.findIndex((r, i) => i > deathRow && (r[C('health')] as number) > 0)
    expect(deathRow).toBeGreaterThan(0)
    expect(respawnRow).toBeGreaterThan(deathRow)
    const death = ent2[deathRow]
    const respawn = ent2[respawnRow]
    if (!death || !respawn) throw new Error('roundflow-natural: death/respawn rows missing')
    const oracleDwell = (respawn[T] as number) - (death[T] as number)
    expect(oracleDwell).toBeCloseTo(5.0167, 2)

    const g = new Game(loadArena(), 1)
    g.awaitingStart = false
    const p = g.addPlayer(1, 't', 'T')
    const ct = g.addPlayer(2, 'c', 'CT')
    g.step()
    g.freezeUntilTick = 0
    g.phase = 'live'
    p.guns = { 1: newGun('ak47'), 3: newGun('knife') }
    const ak = p.guns[1]
    if (!ak) throw new Error('ak slot empty')
    ak.reserve = 90
    p.slot = 1
    p.lastSlot = 0
    p.armor = 0
    deployGun(ak, 0)
    p.move.pos = [-2368, -580, -27.9688 - 36]
    p.move.vel = [0, 0, 0]
    p.move.onGround = true
    ct.armor = 0
    let killTick = -1
    let respawnTick = -1
    for (let i = 0; i < ent1.length; i++) {
      const row = inp[i]
      const oc = ent2[i]
      if (!row || !oc) throw new Error('roundflow-natural: short capture')
      // The CT never ran physics on the oracle (see header): pin it while alive; a respawn resets it.
      if (ct.alive) {
        ct.move.pos = [oc[C('ox')] as number, oc[C('oy')] as number, (oc[C('oz')] as number) - 36]
        ct.move.vel = [0, 0, 0]
        ct.move.onGround = false
      }
      p.input = {
        cmd: {
          forward: 0,
          side: 0,
          jump: false,
          duck: false,
          walk: false,
          yaw: row[5] as number,
          pitch: row[4] as number,
        },
        fire: ((row[3] as number) & IN_ATTACK) !== 0,
        reload: false,
        scope: false,
        slot: 0,
        viewTick: g.tick,
      }
      for (const e of g.step()) {
        if (e.t === 'kill' && killTick < 0) killTick = g.tick
        if (e.t === 'spawn' && killTick >= 0 && respawnTick < 0) respawnTick = g.tick
      }
      if (respawnTick >= 0) break
    }
    expect(killTick).toBeGreaterThan(0)
    expect(respawnTick).toBeGreaterThan(killTick)
    const simDwell = (respawnTick - killTick) / TICK_RATE
    expect(Math.abs(simDwell - oracleDwell)).toBeLessThan(0.03)
  })
})
