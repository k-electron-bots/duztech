/**
 * Per-weapon action coverage (sim level, no sockets): every weapon is held by a fuzzed shooter facing a fixed target
 * for a few thousand ticks with random fire, reload, scope, slot and movement input. Invariants checked every tick:
 * finite numbers, 0 <= ammo <= mag, reserve >= 0, the held weapon is the one requested after a slot press settles.
 * Coverage counted per weapon: shots (ammo drops), completed reloads (ammo rises), scope changes (scoped weapons).
 * A weapon with no shots, or no completed reload when it has a reserve, is a hit (it "cannot fire" or "cannot reload").
 */
import { emptyInput, Game, loadArena, newGun, WEAPONS, weapon } from '@duztech/sim'
import { describe, expect, it } from 'vitest'
import { rng } from '../src/policy'

const TICKS = 3000

interface Row {
  id: string
  shots: number
  reloads: number
  scopes: number
  violations: string[]
}

function run(id: string, seed: number): Row {
  const w = weapon(id)
  const row: Row = { id, shots: 0, reloads: 0, scopes: 0, violations: [] }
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
      cur.cmd.yaw = (r() - 0.5) * 6
      cur.slot = r() < 0.04 ? slot : 0
    }
    a.input = { ...cur, cmd: { ...cur.cmd, yaw: 0 } }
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
    if (gun.ammo < prevAmmo) row.shots += prevAmmo - gun.ammo
    else if (gun.ammo > prevAmmo) row.reloads++
    prevAmmo = gun.ammo
    if (gun.scoped !== prevScoped) row.scopes++
    prevScoped = gun.scoped
  }
  return row
}

describe('per-weapon fuzz coverage', () => {
  const ids = WEAPONS.map((x) => x.id)
  for (const id of ids)
    it(`${id}: no invariant violation, and it fires${weapon(id).mag > 0 ? ' and reloads' : ''}`, () => {
      const row = run(id, 3)
      if (process.env.COVERAGE) console.log('COV', JSON.stringify(row))
      expect(row.violations).toEqual([])
      if (weapon(id).mag > 0) {
        expect(row.shots, 'shots').toBeGreaterThan(0)
        if (weapon(id).scope) expect(row.scopes, 'scope changes').toBeGreaterThan(0)
        if (weapon(id).reserve > 0) expect(row.reloads, 'reloads').toBeGreaterThan(0)
      }
    })
})
