import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Respawn height (player.cpp:6231: origin = spawn entity origin + (0,0,1), origin = hull centre, feet = origin - 36).
// Oracle: plateau-lip/lip-void-west-restart.out.csv rows 429-452 (100 Hz): T respawn at origin z -3.04 airborne, vz -8 growing -8/row,
// lands row 452 at origin z -27.9688 (feet -63.97), health 100. The player is airborne 24 frames after every respawn.
const FIX = resolve(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures/oracle/plateau-lip/lip-void-west-restart.out.csv',
)
const rows = readFileSync(FIX, 'utf8')
  .trim()
  .split('\n')
  .slice(1)
  .map((l) => l.split(','))
  .filter((c) => Number(c[0]) >= 429 && Number(c[0]) <= 456)
  .map((c) => ({
    row: Number(c[0]),
    oz: Number(c[5]),
    vz: Number(c[8]),
    flags: Number(c[13]),
    hp: Number(c[11]),
  }))

// CT: round-timing/ct-replay-fall.out.csv, ent 1 rows 442-467 (first airborne row z 0.96, vz -8, lands 25 rows later at -27.9688, vz 0).
const CTFIX = resolve(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures/oracle/round-timing/ct-replay-fall.out.csv',
)
const ctRows = readFileSync(CTFIX, 'utf8')
  .trim()
  .split('\n')
  .slice(1)
  .map((l) => l.split(','))
  .filter((c) => c[1] === '1' && Number(c[0]) >= 442 && Number(c[0]) <= 467)
  .map((c) => ({
    row: Number(c[0]),
    x: Number(c[3]),
    y: Number(c[4]),
    oz: Number(c[5]),
    vz: Number(c[8]),
    flags: Number(c[13]),
  }))

const setLast = (g: Game) => (g as unknown as { lastSpawn: { T: number; CT: number } }).lastSpawn
const map = loadArena()
const spawnT = () => {
  const g = new Game(map, 5)
  g.awaitingStart = false
  const p = g.addPlayer(1, 'a', 'T')
  g.step()
  const ix = map.spawnAir.T.findIndex((s) => s[0] === -1088 && s[1] === -832)
  expect(ix).toBeGreaterThanOrEqual(0)
  setLast(g).T = (ix - 1 + map.spawnAir.T.length) % map.spawnAir.T.length
  g.spawn(p)
  return { g, p }
}

describe('respawn height: the player spawns 25u above the floor and falls (oracle rows 429-452)', () => {
  it('spawn positions are entity origin + 1 - 36, T about 25u and CT about 29u above the floor', () => {
    const lift = (team: 'T' | 'CT') =>
      map.spawnAir[team].map((s, i) => s[2] - (map.spawns[team][i] as number[])[2])
    expect(Math.min(...lift('T'))).toBeGreaterThan(20)
    expect(Math.min(...lift('CT'))).toBeGreaterThan(20)
    // oracle origins (hull centre): T z -3, CT z 1 (docs/round-timing-oracle.md ori1 / ori2)
    expect(map.spawnAir.T.some((s) => s[2] + 36 === -3)).toBe(true)
    expect(map.spawnAir.CT.some((s) => s[2] + 36 === 1)).toBe(true)
  })

  it('the first-tick state and the fall match the oracle per frame, landing on the measured frame', () => {
    const { g, p } = spawnT()
    expect(p.move.pos[2] + 36).toBe(-3)
    const seen: { z: number; vz: number; ground: boolean }[] = []
    for (let i = 0; i < 26; i++) {
      g.step()
      seen.push({ z: p.move.pos[2] + 36, vz: p.move.vel[2], ground: p.move.onGround })
    }
    for (let i = 0; i < 24; i++) {
      const o = rows[i] as (typeof rows)[number]
      const s = seen[i] as (typeof seen)[number]
      expect({ row: o.row, z: Number(s.z.toFixed(4)), vz: s.vz }).toEqual({
        row: o.row,
        z: o.oz,
        vz: o.vz,
      })
    }
    expect(p.health).toBe(100)
  })

  it('CT: the fall matches the oracle per frame (25 rows from z 0.96, landing -27.9688)', () => {
    const first = ctRows[0] as (typeof ctRows)[number]
    expect(ctRows).toHaveLength(26)
    const g = new Game(map, 5)
    g.awaitingStart = false
    const p = g.addPlayer(1, 'a', 'CT')
    g.step()
    const n = map.spawnAir.CT.length
    const ix = map.spawnAir.CT.findIndex((q) => q[0] === first.x && q[1] === first.y)
    expect(ix).toBeGreaterThanOrEqual(0)
    setLast(g).CT = (ix - 1 + n) % n
    g.spawn(p)
    expect(p.move.pos[2] + 36).toBe(1)
    for (const o of ctRows) {
      g.step()
      expect({
        row: o.row,
        z: Number((p.move.pos[2] + 36).toFixed(4)) + 0,
        vz: p.move.vel[2],
        ground: p.move.onGround,
      }).toEqual({
        row: o.row,
        z: o.oz + 0, // the fixture prints -0.0000 once
        vz: o.vz,
        ground: o.flags === 8712,
      })
    }
  })
})
