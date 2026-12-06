/**
 * Per-weapon fuzz coverage sweep (sim level, no sockets). Every weapon is held by a shooter that faces a fixed target
 * (yaw 0, 300u away, health reset every tick) for 3000 ticks of random fire, reload, scope, slot-press and forward input.
 * One seed and one static target: this is a coverage sweep of the basics, not a search of rare states. The knife is
 * covered only by the finite-number check (it has no ammo model).
 *
 * Invariants checked every tick:
 *  - finite numbers; 0 <= ammo <= mag; reserve >= 0 (knife -1 sentinel exempt); the held gun never vanishes;
 *  - reserve never increases; when reserve changes, ammo rises by exactly the amount reserve fell (conservation:
 *    a reload moves rounds, it never creates or loses them, except that one shot may land on the same tick, so the ammo
 *    change is -dr or -dr-1); a shot lowers ammo and leaves reserve alone;
 *  - shotguns (m3, xm1014) insert at most one shell per tick;
 *  - a magazine reload in progress implies reserve > 0 (no reload starts with nothing to load).
 * Floors per weapon (FLOORS below) are about half the observed counts of this seed: shots = rounds fired, loads = ticks
 * on which ammo rose (one per magazine reload, one per shell for shotguns), scopes = zoom changes.
 */
import { emptyInput, Game, loadArena, newGun, WEAPONS, weapon } from '@duztech/sim'
import { describe, expect, it } from 'vitest'
import { rng } from '../src/policy'

const TICKS = 3000

/** [shots, loads, scopes] floors, ~half of the observed counts (seed 3, 3000 ticks) so a dead action goes red. */
const FLOORS: Record<string, [number, number, number]> = {
  glock18: [21, 3, 0],
  usp: [11, 2, 0],
  p228: [19, 2, 0],
  deagle: [15, 3, 0],
  elites: [14, 2, 0],
  fiveseven: [18, 2, 0],
  m3: [9, 5, 0],
  xm1014: [15, 11, 0],
  mac10: [58, 2, 0],
  tmp: [66, 2, 0],
  mp5: [59, 2, 0],
  ump45: [40, 2, 0],
  p90: [73, 2, 0],
  galil: [62, 2, 0],
  famas: [53, 2, 0],
  ak47: [59, 2, 0],
  m4a1: [48, 1, 0],
  sg552: [58, 2, 7],
  aug: [57, 2, 5],
  scout: [8, 1, 26],
  awp: [7, 1, 0],
  g3sg1: [29, 1, 6],
  sg550: [34, 1, 7],
  m249: [47, 1, 0],
}

interface Row {
  id: string
  shots: number
  loads: number
  scopes: number
  violations: string[]
}

function run(id: string, seed: number): Row {
  const w = weapon(id)
  const row: Row = { id, shots: 0, loads: 0, scopes: 0, violations: [] }
  const g = new Game(loadArena(), seed)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.startRound()
  while (g.phase === 'freeze') g.step()
  a.move.pos = [-1500, -500, -64]
  b.move.pos = [-1500 + 300, -500, -64]
  const slot = (w.slot === 3 ? 3 : w.slot === 2 ? 2 : 1) as 1 | 2 | 3
  a.guns[slot] = newGun(id)
  a.slot = slot
  const r = rng(seed * 7 + id.length)
  let prevAmmo = a.guns[slot]?.ammo ?? 0
  let prevReserve = a.guns[slot]?.reserve ?? 0
  let prevScoped = 0
  let hold = 0
  let cur = emptyInput()
  for (let t = 0; t < TICKS; t++) {
    if (hold-- <= 0) {
      hold = 1 + Math.floor(r() * 15)
      cur = emptyInput()
      cur.fire = r() < 0.6
      cur.reload = r() < 0.05
      cur.scope = r() < 0.05
      cur.cmd.forward = r() < 0.3 ? 1 : 0
      cur.slot = r() < 0.04 ? slot : 0
    }
    a.input = cur
    b.input = emptyInput()
    b.health = 100
    b.alive = true
    g.step()
    const gun = a.guns[slot]
    if (!gun) {
      row.violations.push(`tick ${t}: held gun vanished`)
      break
    }
    const nums = [gun.ammo, gun.reserve, ...a.move.pos, ...a.move.vel]
    if (nums.some((v) => !Number.isFinite(v))) row.violations.push(`tick ${t}: non-finite value`)
    if (w.mag > 0 && (gun.ammo < 0 || gun.ammo > w.mag))
      row.violations.push(`tick ${t}: ammo ${gun.ammo} outside 0..${w.mag}`)
    if (w.cls !== 'knife' && gun.reserve < 0)
      row.violations.push(`tick ${t}: reserve ${gun.reserve}`)
    if (w.cls !== 'knife') {
      const da = gun.ammo - prevAmmo
      const dr = gun.reserve - prevReserve
      if (dr > 0) row.violations.push(`tick ${t}: reserve rose by ${dr}`)
      if (dr !== 0 && da !== -dr && da !== -dr - 1)
        row.violations.push(
          `tick ${t}: reserve ${dr} but ammo ${da} (rounds not conserved, allowing one shot on the same tick)`,
        )
      if (da > 0 && dr === 0)
        row.violations.push(`tick ${t}: ammo rose by ${da} without taking reserve`)
      if (w.shell && da > 1)
        row.violations.push(`tick ${t}: shotgun inserted ${da} shells in one tick`)
      if (!w.shell && gun.reloadDoneTick !== 0 && gun.reserve <= 0)
        row.violations.push(`tick ${t}: reload in progress with reserve ${gun.reserve}`)
      if (da < 0) row.shots += -da
      else if (da > 0) row.loads++
    }
    prevAmmo = gun.ammo
    prevReserve = gun.reserve
    if (gun.scoped !== prevScoped) row.scopes++
    prevScoped = gun.scoped
  }
  return row
}

describe('per-weapon fuzz coverage', () => {
  for (const id of WEAPONS.map((x) => x.id))
    it(`${id}: invariants hold and the action floors are met`, () => {
      const row = run(id, 3)
      if (process.env.COVERAGE) console.log('COV', JSON.stringify(row))
      expect(row.violations).toEqual([])
      const f = FLOORS[id]
      if (weapon(id).mag === 0) return expect(f).toBeUndefined()
      expect(f, 'floor entry').toBeDefined()
      expect(row.shots, 'shots').toBeGreaterThanOrEqual(f?.[0] ?? 1)
      expect(row.loads, 'loads').toBeGreaterThanOrEqual(f?.[1] ?? 1)
      expect(row.scopes, 'scope changes').toBeGreaterThanOrEqual(f?.[2] ?? 0)
    })
})
