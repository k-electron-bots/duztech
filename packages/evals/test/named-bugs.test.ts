/**
 * The two bugs Karim named, as end-to-end tests through the real sim step and the client's own overlay decision:
 *  1. sniper reticle: a scoped sniper must show the scope overlay (decideOverlay is the function main.ts calls) and an
 *     unscoped or dead player must not; the scope-no-overlay detector fed through `noteRender` stays quiet.
 *  2. knife stuck after shooting: after firing, reloading, emptying a magazine or dropping to the pistol, a switch to the
 *     knife and back to the primary lands within the deploy time and the primary shoots again.
 * Sim-level, one map spot, one seed: a regression pin for these two families, not a search.
 */

import { emptyInput, Game, loadArena, newGun, weapon } from '@duztech/sim'
import { describe, expect, it } from 'vitest'
import { decideOverlay } from '../../../apps/client/src/overlay-decision'
import { Detectors } from '../src/detectors'

function setup(id: string) {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.startRound()
  while (g.phase === 'freeze') g.step()
  a.move.pos = [-1500, -500, -64]
  b.move.pos = [-1500 + 400, -500, -64]
  a.guns[1] = newGun(id)
  a.slot = 1
  /** Runs n ticks; returns how many ticks the primary's magazine dropped (rounds fired). */
  const step = (n: number, patch: (i: ReturnType<typeof emptyInput>) => void = () => {}) => {
    let shots = 0
    for (let t = 0; t < n; t++) {
      const was = a.guns[1]?.ammo ?? 0
      const i = emptyInput()
      patch(i)
      a.input = i
      b.input = emptyInput()
      b.health = 100
      g.step()
      if ((a.guns[1]?.ammo ?? 0) < was) shots++
    }
    return shots
  }
  return { g, a, step }
}

describe('sniper reticle, end to end', () => {
  for (const id of ['awp', 'scout', 'g3sg1', 'sg550'])
    it(`${id}: overlay visible exactly while scoped, hidden when unscoped or dead`, () => {
      const { a, step } = setup(id)
      const det = new Detectors()
      let scopedTicks = 0
      let overlayTicks = 0
      const watch = () => {
        const gun = a.guns[a.slot]
        const d = decideOverlay({
          alive: a.alive,
          scoped: gun?.scoped ?? 0,
          weapon: gun?.weaponId ?? '',
        })
        const scoped = (gun?.scoped ?? 0) > 0 && a.alive
        if (scoped) scopedTicks++
        if (d.scopeOverlayVisible) overlayTicks++
        expect(d.scopeOverlayVisible, `overlay vs scoped at tick`).toBe(scoped)
        det.noteRender(1, 0, {
          scoped,
          weaponClass: weapon(id).cls,
          overlayVisible: d.scopeOverlayVisible,
        })
      }
      step(150) // deploy
      for (let k = 0; k < 6; k++) {
        step(1, (i) => (i.scope = true))
        for (let t = 0; t < 120; t++) {
          step(1, (i) => (i.fire = t === 60))
          watch()
        }
      }
      expect(scopedTicks).toBeGreaterThan(100) // the scope really engaged: this is not a vacuous pass
      expect(overlayTicks).toBe(scopedTicks)
      a.alive = false
      step(1)
      watch()
      expect(det.hits).toEqual([])
    })
})

describe('knife stuck after shooting, end to end', () => {
  const settle = weapon('knife').deployTicks ?? 100
  for (const id of ['ak47', 'm4a1', 'awp', 'm3', 'mp5'])
    it(`${id}: knife and back lands after fire, reload, empty magazine and pistol use`, () => {
      const { a, step } = setup(id)
      const gun = () => {
        const primary = a.guns[1]
        if (!primary) throw new Error(`Missing ${id} in the primary slot`)
        return primary
      }
      step(200)
      const cases: [string, () => void][] = [
        ['after firing', () => step(30, (i) => (i.fire = true))],
        ['mid reload', () => step(5, (i) => (i.reload = true))],
        ['after emptying the magazine', () => (gun().ammo = 0)],
        [
          'after pistol use',
          () => {
            step(1, (i) => (i.slot = 2))
            step(120)
            step(60, (i) => (i.fire = true))
            step(1, (i) => (i.slot = 1))
            step(200)
          },
        ],
      ]
      for (const [name, prep] of cases) {
        gun().ammo = weapon(id).mag // fresh magazine and reserve per case so earlier cases do not starve later ones
        gun().reserve = weapon(id).reserve
        prep()
        step(1, (i) => (i.slot = 3))
        step(settle + 40)
        expect(a.slot, `${id} ${name}: knife`).toBe(3)
        step(1, (i) => (i.slot = 1))
        step(weapon(id).deployTicks ?? 100 + 40)
        expect(a.slot, `${id} ${name}: primary`).toBe(1)
        // Trigger pressed in bursts: the reference only auto-reloads an empty weapon with the trigger released.
        let shots = 0
        for (let k = 0; k < 25; k++) {
          shots += step(20, (i) => (i.fire = true))
          step(20)
        }
        expect(shots, `${id} ${name}: shoots again`).toBeGreaterThan(0)
        step(300)
      }
    })
})
