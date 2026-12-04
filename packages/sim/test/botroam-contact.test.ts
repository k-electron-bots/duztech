import { describe, expect, it } from 'vitest'
import { botThink } from '../src/bot'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { roamPlan } from '../src/botroam'
import { type NavNode, navFor } from '../src/nav'
import { Rng } from '../src/rng'

/** Ticks until any bot has a clear line of sight to an enemy (after the freeze). Bots must find each other by roaming. */
function firstContact(seed: number): { los: number; kills: number[]; share: number } {
  const nav = navFor(loadArena())
  const wps = roamPlan(nav).waypoints
  const visited = new Set<number>()
  const kills: number[] = []
  let los = -1
  const map = loadArena()
  const g = new Game(map, seed)
  g.awaitingStart = false
  const rng = new Rng(seed)
  for (let i = 0; i < 3; i++) {
    g.addPlayer(i + 1, `t${i}`, 'T', true)
    g.addPlayer(i + 101, `ct${i}`, 'CT', true)
  }
  for (let t = 0; t < 120 * 60; t++) {
    for (const p of g.players.values()) botThink(g, p, rng, 0.6)
    for (const e of g.step()) if (e.t === 'kill') kills.push(t)
    if (t % 6) continue
    for (const p of g.players.values())
      if (p.alive && p.move.onGround)
        for (const w of wps) {
          const n = nav.nodes[w] as NavNode
          if (
            Math.hypot(n.pos[0] - p.move.pos[0], n.pos[1] - p.move.pos[1]) < 64 &&
            Math.abs(n.pos[2] - p.move.pos[2]) < 24
          )
            visited.add(w)
        }
    for (const a of g.players.values())
      for (const b of g.players.values()) {
        if (!a.alive || !b.alive || a.team === b.team) continue
        const eye = g.eyePos(a)
        const dx = b.move.pos[0] - eye[0]
        const dy = b.move.pos[1] - eye[1]
        const dz = b.move.pos[2] + 48 - eye[2]
        const d = Math.hypot(dx, dy, dz)
        if (los < 0 && g.map.world.raycast(eye, [dx / d, dy / d, dz / d], d) >= d - 1) los = t
      }
  }
  return { los, kills, share: visited.size / wps.length }
}

describe('roam: 3v3 bots find each other without tracking through walls', () => {
  // Measured over seeds 1 to 6: first kill at tick 333 to 583 (5.5 to 9.7 s). The ceiling leaves slack above the maximum.
  it('every seed has a first kill within 15 simulated seconds and a steady kill rate', () => {
    // Kills in 120 s per seed are chaotic (a one-tick shift in the fire gate moved seed 4 from 14 to 6), so the floor per
    // seed is 5 and the steady rate is pinned on the total (measured 72 before the fire delay port, 67 after; floor 60).
    let total = 0
    for (const s of [1, 2, 3, 4, 5, 6]) {
      const r = firstContact(s)
      expect(r.los).toBeGreaterThanOrEqual(0)
      expect(r.kills.length).toBeGreaterThan(4)
      expect(r.kills[0] as number).toBeLessThan(900)
      total += r.kills.length
    }
    expect(total).toBeGreaterThan(60)
  }, 90000)
})
