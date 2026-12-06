// Armoury pickup against the oracle traces (fixtures/oracle/armoury-pickup, docs/armoury-pickup-oracle.md).
// Fresh (pistol only): next tick the primary is in slot 1 with clip 30, reserve 60 (not the 90 max carry), and the
// active weapon switched to it. Held primary: nothing changes for 80 ticks.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'

const dir = new URL('./fixtures/oracle/armoury-pickup/', import.meta.url)
const lines = (f: string) =>
  readFileSync(new URL(f, dir), 'utf8')
    .split('\n')
    .filter((l) => l.startsWith('DUZARM t='))
const M4A1_WID = 22
const map = loadArena()
const mk = () => {
  const g = new Game(map, 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  g.addPlayer(2, 'b', 'CT')
  g.step()
  const pk = map.pickups.find((p) => p.weapon === 'm4a1') as (typeof map.pickups)[number]
  return { g, a, pk }
}

describe('armoury pickup vs oracle traces', () => {
  it('fresh: oracle shows clip 30, 556Nato 60, active switched; the sim matches', () => {
    const after = lines('arm-fresh.trace.txt')[1] as string // first tick after touch
    expect(after).toContain(`active=${M4A1_WID} [1]wid=${M4A1_WID},clip=30`)
    expect(after).toContain('ammo: 4=60')
    const { g, a, pk } = mk()
    a.move.pos = [...pk.pos]
    g.step()
    expect(a.guns[1]?.weaponId).toBe('m4a1')
    expect(a.guns[1]?.ammo).toBe(30)
    expect(a.guns[1]?.reserve).toBe(60)
    expect(a.slot).toBe(1)
  })
  it('held primary: oracle shows no change for 80 ticks; the sim keeps the gun, its ammo and the item', () => {
    const ls = lines('arm-held.trace.txt')
    expect(ls[ls.length - 1]?.replace(/t=\S+ n=\d+ /, '')).toBe(ls[0]?.replace(/t=\S+ n=\d+ /, ''))
    const { g, a, pk } = mk()
    a.guns[1] = newGun('ak47')
    a.guns[1].reserve = 90
    a.move.pos = [...pk.pos]
    for (let i = 0; i < 80; i++) {
      const ev = g.step()
      expect(ev.some((e) => e.t === 'pickup')).toBe(false)
    }
    expect(a.guns[1]?.weaponId).toBe('ak47')
    expect(a.guns[1]?.ammo).toBe(30)
    expect(a.guns[1]?.reserve).toBe(90)
    expect(g.pickupAvailable(map.pickups.indexOf(pk))).toBe(true)
  })
})
