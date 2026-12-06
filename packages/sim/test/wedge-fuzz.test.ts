import { describe, expect, it } from 'vitest'
import { TICK_RATE } from '../src/constants'
import { Game, type Player, emptyInput } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { weapon } from '../src/weapons'

// Wedge audit (Karim 12-06: "there might be 100s of other bugs... find and kill"): seeded random
// input streams across the weapon-switch / scope / knife / reload / death / round-restart state
// space, asserting the sim never reaches a state a settled player cannot act from. Two layers:
//  1. per-tick invariants over every gun and player (timers finite and in range, scope level in
//     range and cleared while reloading, ammo bounds, a live player always holds a real gun);
//  2. a sanity tail: whatever the stream left behind, every carried weapon must still deploy,
//     fire and (where scoped) zoom after a settle.
// A failing seed is deterministic: re-run it standalone to characterize, never re-seed to green.
const FLOOR = -64
const A: [number, number, number] = [-2350, -416, FLOOR]

const mulberry32 = (seed: number) => {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const mk = (primary: string, pistol: string) => {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  g.freezeUntilTick = 0
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.step()
  a.move.pos = [...A]
  a.move.vel = [0, 0, 0]
  b.move.pos = [A[0] + 1000, A[1], FLOOR]
  b.move.vel = [0, 0, 0]
  a.guns[1] = newGun(primary)
  a.guns[2] = newGun(pistol)
  a.guns[3] ??= newGun('knife')
  for (const s of [1, 2, 3] as const) {
    const gun = a.guns[s]
    if (gun && weapon(gun.weaponId).mag > 0) gun.reserve = weapon(gun.weaponId).reserve
  }
  return { g, a, b }
}

const clear = (g: Game, p: Player) => {
  p.input = { ...emptyInput(), viewTick: g.tick }
}

const settle = (g: Game, p: Player, ticks: number) => {
  for (let i = 0; i < ticks; i++) {
    clear(g, p)
    g.step()
  }
}

const checkInvariants = (g: Game, ps: Player[]) => {
  for (const p of ps) {
    expect([1, 2, 3]).toContain(p.slot)
    if (p.alive) expect(p.guns[p.slot], `tick ${g.tick}: live player holds no gun`).toBeTruthy()
    for (const s of [1, 2, 3] as const) {
      const gun = p.guns[s]
      if (!gun) continue
      const w = weapon(gun.weaponId)
      for (const t of [
        gun.deployUntilTick,
        gun.nextFireTick,
        gun.nextSecondaryTick,
        gun.reloadDoneTick,
      ]) {
        expect(Number.isFinite(t), `tick ${g.tick} ${gun.weaponId} timer finite`).toBe(true)
        expect(t, `tick ${g.tick} ${gun.weaponId} timer >= 0`).toBeGreaterThanOrEqual(0)
      }
      expect(Number.isInteger(gun.scoped)).toBe(true)
      expect(gun.scoped, `tick ${g.tick} ${gun.weaponId} scope in range`).toBeGreaterThanOrEqual(0)
      expect(gun.scoped).toBeLessThanOrEqual(w.scope?.length ?? 0)
      // Reload() clears the zoom at start and SecondaryAttack refuses while a reload runs.
      if (gun.reloadDoneTick > 0) expect(gun.scoped, `tick ${g.tick} scoped mid-reload`).toBe(0)
      expect(gun.resumeScope).toBeGreaterThanOrEqual(0)
      expect(gun.resumeScope).toBeLessThanOrEqual(w.scope?.length ?? 0)
      // No-mag weapons (WEAPON_NOCLIP: knife, nades) carry m_iClip/ammo -1 by convention [R];
      // mag weapons stay within [0, mag] with a non-negative reserve.
      if (w.mag === 0) {
        expect(gun.ammo).toBe(-1)
        expect(gun.reserve).toBe(-1)
      } else {
        expect(gun.ammo).toBeGreaterThanOrEqual(0)
        expect(gun.ammo).toBeLessThanOrEqual(w.mag)
        expect(gun.reserve).toBeGreaterThanOrEqual(0)
      }
      expect(gun.burstLeft).toBeGreaterThanOrEqual(0)
      expect(gun.burstLeft).toBeLessThanOrEqual(w.burst?.rounds ?? 0)
    }
  }
}

describe('wedge fuzz: random input streams never wedge the weapon state', () => {
  for (const [primary, pistol] of [
    ['awp', 'usp'],
    ['m4a1', 'glock18'],
  ] as const) {
    for (let seed = 1; seed <= 8; seed++) {
      it(`${primary}/${pistol} seed ${seed}: invariants hold and every weapon still acts after the stream`, () => {
        const rng = mulberry32(seed * 1000 + (primary === 'awp' ? 0 : 500))
        const { g, a, b } = mk(primary, pistol)
        let firing = false
        const TICKS = 1500
        for (let i = 0; i < TICKS; i++) {
          const inp = emptyInput()
          inp.viewTick = g.tick
          inp.cmd.yaw = rng() * 720 - 360
          inp.cmd.pitch = rng() * 178 - 89
          if (rng() < 0.3) inp.cmd.forward = rng() < 0.5 ? 400 : -400
          if (rng() < 0.1) inp.cmd.duck = true
          if (rng() < 0.05) inp.cmd.jump = true
          if (rng() < 0.12) firing = !firing
          inp.fire = firing
          if (firing && rng() < 0.5) inp.firePresses = 1
          if (rng() < 0.06) inp.scope = true
          if (rng() < 0.05) inp.reload = true
          if (rng() < 0.07) inp.slot = 1 + Math.floor(rng() * 3)
          if (rng() < 0.03) inp.lastinv = true
          if (rng() < 0.015) inp.drop = true
          if (rng() < 0.008) inp.suicide = true
          a.input = inp
          if (rng() < 0.004) g.startRound()
          g.step()
          if (i % 100 === 0 && b.alive) b.health = 100 // keep the round running
          checkInvariants(g, [a, b])
        }
        // Sanity tail: from wherever the stream landed, every carried weapon still works.
        if (!a.alive) g.startRound()
        g.freezeUntilTick = 0
        for (const s of [1, 2, 3] as const) {
          const gun = a.guns[s]
          if (!gun) continue
          a.input = { ...emptyInput(), slot: s, viewTick: g.tick }
          g.step()
          settle(g, a, 7 * TICK_RATE) // past freeze (6 s), deploy and any scope lock
          expect(a.slot).toBe(s)
          const w = weapon(gun.weaponId)
          if (w.mag > 0 && gun.ammo === 0) {
            a.input = { ...emptyInput(), reload: true, viewTick: g.tick }
            g.step()
            settle(g, a, 5 * TICK_RATE)
            expect(gun.ammo, `${gun.weaponId} reloads after the stream`).toBeGreaterThan(0)
          }
          const ammoBefore = gun.ammo
          const fireTick = g.tick
          a.input = { ...emptyInput(), fire: true, firePresses: 1, viewTick: g.tick }
          g.step()
          clear(g, a)
          // The knife assertion keys on the re-arm timer (the melee event type lands with #510;
          // upgrade this to the event check once that merges).
          if (s === 3) expect(gun.nextFireTick, 'knife still swings').toBeGreaterThan(fireTick)
          else expect(gun.ammo, `${gun.weaponId} still fires`).toBeLessThan(ammoBefore)
          if (w.scope) {
            settle(g, a, 2 * TICK_RATE) // past the bolt cycle and zoom cooldown
            a.input = { ...emptyInput(), scope: true, viewTick: g.tick }
            g.step()
            expect(gun.scoped, `${gun.weaponId} still zooms`).toBe(1)
            clear(g, a)
          }
        }
      })
    }
  }

  it('dead players are inert: a full input spray changes no weapon state', () => {
    const { g, a } = mk('awp', 'usp')
    settle(g, a, 2 * TICK_RATE)
    a.health = 1
    a.input = { ...emptyInput(), suicide: true, viewTick: g.tick }
    g.step()
    expect(a.alive).toBe(false)
    const snap = JSON.stringify({
      slot: a.slot,
      guns: [1, 2, 3].map((s) => {
        const gun = a.guns[s as 1 | 2 | 3]
        return (
          gun && {
            ammo: gun.ammo,
            reserve: gun.reserve,
            scoped: gun.scoped,
            reloadDoneTick: gun.reloadDoneTick,
          }
        )
      }),
    })
    for (let i = 0; i < 100; i++) {
      a.input = {
        ...emptyInput(),
        fire: i % 2 === 0,
        firePresses: 1,
        scope: i % 3 === 0,
        reload: i % 5 === 0,
        slot: (i % 3) + 1,
        drop: i % 7 === 0,
        viewTick: g.tick,
      }
      g.step()
    }
    expect(
      JSON.stringify({
        slot: a.slot,
        guns: [1, 2, 3].map((s) => {
          const gun = a.guns[s as 1 | 2 | 3]
          return (
            gun && {
              ammo: gun.ammo,
              reserve: gun.reserve,
              scoped: gun.scoped,
              reloadDoneTick: gun.reloadDoneTick,
            }
          )
        }),
      }),
    ).toBe(snap)
  })
})
