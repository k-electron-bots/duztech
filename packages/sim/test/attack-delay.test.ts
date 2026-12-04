import { describe, expect, it } from 'vitest'
import { type FireInput, newGun, tryFire } from '../src/gun'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

// Row 1.143, source: weapons.cpp GetNextAttackDelay. The stock build returns time + delay with no
// creep term (the creep correction sits behind REGAMEDLL_BUILD_6153 and is off in the default
// build); the rig saw no shot-spacing drift beyond frame jitter. The replica therefore has a
// fixed spacing: every shot of a held auto weapon lands exactly one cycle after the last.
describe('attack delay has no creep (1.143)', () => {
  it.each(['ak47', 'm4a1', 'mp5', 'm249'])(
    '%s: held fire spacing is constant over 400 ticks',
    (id) => {
      const g = newGun(id)
      g.ammo = 1000
      const rng = new Rng(1)
      const ticks: number[] = []
      for (let t = 100; t < 500; t++) {
        const i: FireInput = {
          tick: t,
          seed: 0,
          speed2d: 0,
          onGround: true,
          ducked: false,
          yaw: 0,
          pitch: 0,
          trigger: true,
          triggerEdge: t === 100,
          rng,
        }
        if (tryFire(g, i)) ticks.push(t)
      }
      const w = weapon(id)
      const cycle = w.cycleTicks ?? Math.max(1, Math.round((60 / w.rpm) * 100))
      expect(ticks.length).toBeGreaterThan(10)
      for (let k = 1; k < ticks.length; k++) expect(ticks[k] - ticks[k - 1]).toBe(cycle)
    },
  )
})
