import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DT } from '../src/constants'
import { Game } from '../src/game'
import { deployGun, newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'

// Session differential: 6000 frames (60 s) of scripted play on aim_duztec, replayed input for input
// in the source-built reference dll oracle (the reference engine) and in the sim's own Game, compared frame by
// frame. See fixtures/oracle/README.md and tools/oracle-session/gen-session.py. The oracle bot is
// teleported to (-2368,-416,300) at frame 0 (DUZ_SETPOS), so the session opens with a 328-unit fall
// (fall damage 100 -> 55), then runs/jumps/ducks around the plateau, three AK burst strings with
// full reloads, and knife<->AK switches. One fake client, bot AI stopped (bot_stop 1).
// in.csv rows: forward,side,up,buttons,pitch,yaw,msec,select,seed (buttons: 1 attack, 2 jump,
// 4 duck, 8192 reload; select: 1 knife, 2 ak47). The seed field is reserved: on the bot replay path
// the spread seed is engine-generated via CmdStart (sv_user.cpp:973), not usercmd-carried, and
// spread is not a compared field.
const IN_ATTACK = 1
const IN_JUMP = 2
const IN_DUCK = 4
const IN_RELOAD = 8192
const FL_ONGROUND = 512
const FL_INWATER = 16
const FL_DUCKING = 16384
const CSWID: Record<string, number> = { ak47: 28, knife: 29 }

// Tolerances: float32 (engine) vs float64 (sim), per movement/weapon differential precedents.
// TOL_XY: the engine accumulates origin in float32 while the sim uses float64, so position error is
// an accumulating random walk even with velocities identical (measured over this 6000-frame replay:
// |dx| wanders 0 -> 0.0251 max at f3082 -> 0.0001 at f5999, |dy| max 0.0094, |dvel| max
// per-component 6.8e-4, under TOL_V). 1e-2 is crossed by quantization alone around f2558; 0.05
// gives ~2x headroom.
const TOL_XY = 0.05
const TOL_Z = 5e-3
const TOL_V = 1e-3
const TOL_ACC = 1e-3
const TOL_PUNCH = 0.05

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
  const col = (n: string) => header.indexOf(n)
  return { inp: rd(`${name}.in.csv`), out: rd(`${name}.out.csv`).slice(1), col }
}

interface Div {
  frame: number
  field: string
  sim: number
  oracle: number
}

describe('sim Game vs reference dll oracle: 60 s session on aim_duztec (input-for-input)', () => {
  it('frame-by-frame state parity with first and distinct divergence report', () => {
    const { inp, out, col } = load('session')
    const C = (n: string) => col(n)
    const g = new Game(loadArena(), 1)
    g.awaitingStart = false
    const p = g.addPlayer(1, 'p', 'T')
    g.step() // spawn; round is in freeze. One player only: the tick-end elimination check returns
    // on an empty opposing team (game.ts checkElimination), so the round cannot end mid-session.
    g.freezeUntilTick = 0
    g.phase = 'live'
    // Mirror the hook loadout (DUZ_GIVE=weapon_ak47): strip spawn items, knife + AK, 90 reserve.
    const ak = newGun('ak47')
    p.guns = { 1: ak, 3: newGun('knife') }
    ak.reserve = 90
    p.slot = 1
    p.lastSlot = 0
    p.armor = 0 // spawn armor 100 is a deliberate product choice (ledger 1.36/1.171), not a reference fact
    deployGun(ak, 0)
    // KickBack's lateral flip draw comes from the engine global RNG on the oracle side, which the
    // sim cannot reproduce (weapon-oracle README). This recorded session had ZERO flips in all 13
    // shots, so stub the Game rng to never flip; spread uses the per-shot input seed, unaffected.
    ;(g as unknown as { rng: { next: () => number } }).rng = { next: () => 0.9999 }
    // DUZ_SETPOS at replay frame 0.
    p.move.pos = [-2368, -416, 300 - 36] // oracle origin is the hull centre (feet + 36 standing, +18 ducked)
    p.move.vel = [0, 0, 0]
    p.move.onGround = false

    // Frame-time feed for the float32 idle-decay deadline (the c8faee7 port): frame k works with the
    // capture's PRINTED time at row k-1 (command-start convention, the weapon-oracle harness's d4674b8 fix).
    // A synthetic tick*DT grid puts the deadline ON a grid point (f32(39.55)+0.4f == f32(39.95) exactly) and
    // the strict-greater step slips two frames against the oracle's own timebase (measured at frame 3992:
    // oracle steps release+39 on its grid, the sim +41 on the synthetic one). Only the decay path reads
    // absolute time; physics stay on the fixed tick.
    const times = out.map((o) => o[C('time')] as number)
    const divs: Div[] = []
    const seen = new Set<string>()
    const push = (frame: number, field: string, sim: number, oracle: number) => {
      if (!seen.has(field)) {
        seen.add(field)
        divs.push({ frame, field, sim, oracle })
      }
    }

    for (let i = 0; i < out.length; i++) {
      const row = inp[i]
      const b = row[3]
      const sel = row[7]
      p.input = {
        cmd: {
          forward: Math.max(-1, Math.min(1, row[0] / 400)),
          side: Math.max(-1, Math.min(1, row[1] / 400)),
          jump: (b & IN_JUMP) !== 0,
          duck: (b & IN_DUCK) !== 0,
          walk: false,
          yaw: row[5],
          pitch: row[4],
        },
        fire: (b & IN_ATTACK) !== 0,
        reload: (b & IN_RELOAD) !== 0,
        scope: false,
        slot: sel === 1 ? 3 : sel === 2 ? 1 : 0,
        viewTick: g.tick,
      }
      const tFrame =
        i === 0
          ? (times[0] as number) - ((times[1] as number) - (times[0] as number))
          : (times[i - 1] as number)
      g.time0 = tFrame - g.tick * DT
      g.step()
      const o = out[i]
      const gun = p.guns[p.slot]
      // Displacement from row 0 (absorbs any spawn-frame nudge in either engine).
      const checks: [string, number, number, number][] = [
        ['pos.x', p.move.pos[0], o[C('ox')], TOL_XY],
        ['pos.y', p.move.pos[1], o[C('oy')], TOL_XY],
        ['pos.z', p.move.pos[2] + (p.move.ducking ? 18 : 36), o[C('oz')], TOL_Z],
        ['vel.x', p.move.vel[0], o[C('vx')], TOL_V],
        ['vel.y', p.move.vel[1], o[C('vy')], TOL_V],
        ['vel.z', p.move.vel[2], o[C('vz')], TOL_V],
        ['health', p.health, o[C('health')], 0],
        ['armor', p.armor, o[C('armor')], 0],
        [
          'flags',
          (p.move.onGround ? FL_ONGROUND : 0) |
            (p.move.waterLevel >= 1 ? FL_INWATER : 0) |
            (p.move.ducked ? FL_DUCKING : 0),
          o[C('flags')] & (FL_ONGROUND | FL_INWATER | FL_DUCKING),
          0,
        ],
        ['wid', gun ? (CSWID[gun.weaponId] ?? -2) : -1, o[C('wid')], 0],
        ['clip', gun ? gun.ammo : -1, o[C('clip')], 0],
        ['ammo', gun ? gun.reserve : -1, o[C('ammo')], 0],
        ['shots', gun ? Math.ceil(gun.shots - 1e-9) + 0 : -1, o[C('shots')], 0],
        ['acc', gun ? gun.acc : -1, o[C('acc')], TOL_ACC],
        ['punch.x', gun ? -gun.punchPitch : 0, o[C('punchx')], TOL_PUNCH],
        ['punch.y', gun ? gun.punchYaw : 0, o[C('punchy')], TOL_PUNCH],
      ]
      // Timer columns (nextattack/nextatk_plr) are not compared per frame: the oracle carries two
      // countdowns (weapon m_flNextPrimaryAttack + player m_flNextAttack) against the sim's tick-based
      // nextFireTick/nextAttackTick pair, and deploy maps onto the player timer only in the source.
      // Fire timing is covered exactly by the shots/clip/wid columns above.
      for (const [field, sim, oracle, tol] of checks) {
        if (Math.abs(sim - oracle) > tol) push(i, field, sim, oracle)
      }
    }

    if (divs.length) {
      console.log(
        `session divergences: ${divs.length} distinct fields, first at frame ${divs[0].frame}`,
      )
      for (const d of divs.slice(0, 30))
        console.log(`  frame ${d.frame} ${d.field}: sim ${d.sim} vs oracle ${d.oracle}`)
    }
    expect(divs).toEqual([])
  })
})
