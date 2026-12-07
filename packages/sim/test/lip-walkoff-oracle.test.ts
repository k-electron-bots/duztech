import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FALL_SAFE_VELOCITY, FREEZE_SECONDS, ROUND_TIME_SECONDS, TICK_RATE } from '../src/constants'
import { fallDamage } from '../src/damage'
import { Game, type GameEvent } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer } from '../src/movement'

// Plateau lip walk-off differential (docs/plateau-lip-walkoff.md, VERIFIED measurement): the rig bot is placed at
// DUZ_SETPOS on the z=224 plateau and walks off a lip with a constant usercmd (forward 100, yaw 180 west or 0 east,
// msec 10, no damage, no knockback). The in.csv rows are replayed in the sim Game; the out.csv origin is the hull
// centre (feet + 36 standing). Compared at the rig's own landmarks: the first airborne row (flags without
// ONGROUND), +100, +280 and +400 rows after it.
const FL_ONGROUND = 512
const dir = new URL('./fixtures/oracle/plateau-lip/', import.meta.url)
const csv = (f: string) =>
  readFileSync(new URL(f, dir), 'utf8')
    .trim()
    .split('\n')
    .map((l) => l.split(',').map(Number))

function replay(name: string, setpos: [number, number, number]) {
  const inp = csv(`${name}.in.csv`).slice(1)
  const outAll = readFileSync(new URL(`${name}.out.csv`, dir), 'utf8')
    .trim()
    .split('\n')
  const col = (n: string) => outAll[0].split(',').indexOf(n)
  const out = outAll.slice(1).map((l) => l.split(',').map(Number))
  const g = new Game(loadArena(), 1)
  g.awaitingStart = false
  const p = g.addPlayer(1, 'p', 'T')
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  p.move.pos = [setpos[0], setpos[1], setpos[2] - 36]
  p.move.vel = [0, 0, 0]
  p.move.onGround = true
  const sim: { x: number; y: number; z: number; vz: number; ground: boolean }[] = []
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
    sim.push({
      x: p.move.pos[0],
      y: p.move.pos[1],
      z: p.move.pos[2] + (p.move.ducking ? 18 : 36),
      vz: p.move.vel[2],
      ground: p.move.onGround,
    })
  }
  const rig = out.map((o) => ({
    x: o[col('ox')],
    y: o[col('oy')],
    z: o[col('oz')],
    vz: o[col('vz')],
    ground: (o[col('flags')] & FL_ONGROUND) !== 0,
  }))
  const leave = (a: { ground: boolean }[]) => a.findIndex((r, i) => i > 5 && !r.ground)
  return { sim, rig, simLeave: leave(sim), rigLeave: leave(rig), health: p.health }
}

describe('sim Game vs oracle: walk off the plateau lips (docs/plateau-lip-walkoff.md)', () => {
  for (const [name, setpos] of [
    ['lip-west-walk', [-2657, 37, 262]],
    ['lip-east-walk', [-900, -60, 262]],
  ] as const) {
    it(`${name}: leaves on the rig's row, then z, x match at +0/+100/+280/+400 rows, no kill, no clamp`, () => {
      const r = replay(name, [...setpos] as [number, number, number])
      expect(r.simLeave).toBe(r.rigLeave)
      expect(r.health).toBe(100)
      for (const d of [0, 100, 280, 400]) {
        const s = r.sim[r.simLeave + d]
        const o = r.rig[r.rigLeave + d]
        expect(Math.abs(s.z - o.z)).toBeLessThan(0.01)
        expect(Math.abs(s.x - o.x)).toBeLessThan(0.02)
        expect(Math.abs(s.y - o.y)).toBeLessThan(0.02)
        // vz: exact while accelerating (+0, +100: -4, -804). At terminal the rig reports -2000 and the sim -2004: the sim clamps
        // at checkVelocity (movement.ts:287-292, MAX_VELOCITY :93) and then applies the end-of-frame half gravity (:826-828), so
        // the reported vz sits 4 u/s past the clamp. Positions agree, so z is unaffected. [R] reasoning, no rig run: no consumer sees it. Terminal speed
        // needs a drop of about 2500 u (2000^2 / (2 x 800)) and the lowest walkable floor is z -256 (docs/plateau-lip-oracle.md:9),
        // 480 u below the plateau (about 876 u/s at impact), so fall damage (fallVelocity, :834) and the landing punch only ever see speeds
        // below 2000; in the void nothing lands. Hence a bound of 4 u/s, not an exact match.
        expect(Math.abs(s.vz - o.vz)).toBeLessThanOrEqual(d <= 100 ? 0 : 4.001)
      }
      // no kill plane, no clamp: still falling past -4096 on the rig's row (row +400 is z -5249.97) and alive at the end
      expect(r.sim[r.simLeave + 400].z).toBeLessThan(-4096)
      expect(r.sim[r.sim.length - 1].z).toBeLessThan(r.sim[r.simLeave + 400].z)
    })
  }
})

describe('round clock with a void survivor (row 1.46, [R] for the void case)', () => {
  // The rig shows a lone bot falling past z -4096 alive with no kill (docs/plateau-lip-walkoff.md), and time expiry is inert
  // on this map (VERIFIED, docs/roundtime-spawns-oracle.md; multiplay_gamerules.cpp:3027-3112 CheckRoundTimeExpired only
  // re-arms the clock, m_fRoundStartTime = time + 60). So a round whose only living T is in the void, with a CT alive on the
  // floor, stays open through the 300 s expiry and the re-armed 360 s windows. The void-survivor combination itself is
  // source-read only [R]: no rig fixture has a void survivor held through an expiry.
  it('round-clock case only, not a walk-off (T placed by setting pos directly to -2704, 37, -300): one T alive in the void, one CT alive: no round end across 300 s + two 360 s windows, the T is still alive', () => {
    const g = new Game(loadArena(), 7)
    g.awaitingStart = false
    const t = g.addPlayer(1, 't', 'T')
    const ct = g.addPlayer(2, 'c', 'CT')
    g.startRound()
    for (let i = 0; i < (FREEZE_SECONDS + 1) * TICK_RATE; i++) g.step()
    t.move.pos = [-2704, 37, -300]
    t.move.vel = [0, 0, 0]
    t.move.onGround = false
    const ev: GameEvent[] = []
    const horizon = (ROUND_TIME_SECONDS + 2 * 360 + 30) * TICK_RATE
    for (let i = 0; i < horizon; i++) ev.push(...g.step())
    expect(ev.filter((e) => e.t === 'roundEnd')).toEqual([])
    expect(g.phase).toBe('live')
    expect(t.alive).toBe(true)
    expect(t.health).toBe(100)
    expect(t.move.pos[2]).toBeLessThan(-4096)
    expect(ct.alive).toBe(true)
  })
})

describe('consumer pin: plateau (224) to the lowest walkable floor (-256), a 480 u drop', () => {
  // Fall damage is pinned to the rig profile in test/fall-damage.test.ts (drops 100-700 u, within 0.05 hp), which brackets 480 u.
  // Same fall distance gives the same velocity on any floor height (same file), so the -64 pit column x=-2300 stands in
  // for the -256 floor. The landing speed is far below terminal and equals the source formula (v - 500) x (100/600) x 1.25.
  it('lands at the free-fall speed (under 2000) and takes the source-formula damage for that speed', () => {
    const idle = { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: 180, pitch: 0 }
    const bsp = loadArena().bsp
    const m = newPlayerMove([-2300, -416, -64 + 480])
    let v = 0
    for (let i = 0; i < 600 && v === 0; i++) {
      stepPlayer(bsp, m, idle, 250)
      v = m.landed
    }
    const closed = Math.sqrt(2 * 800 * 480)
    expect(v).toBeGreaterThan(closed * 0.985)
    expect(v).toBeLessThan(closed)
    expect(v).toBeLessThan(2000)
    expect(fallDamage(v)).toBeCloseTo((v - FALL_SAFE_VELOCITY) * (100 / 600) * 1.25, 9)
  })
})
