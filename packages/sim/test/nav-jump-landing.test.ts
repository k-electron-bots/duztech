import { describe, expect, it } from 'vitest'
import { follow, newFollow } from '../src/botnav'
import { loadArena } from '../src/maps/arena'
import { stepPlayer } from '../src/movement'
import { type NavNode, floorProbe, navFor, settle } from '../src/nav'

const map = loadArena()
const g = navFor(map)
const probe = floorProbe(map)
const SPEEDS = [210, 220, 230, 240, 250]
const RING: [number, number][] = [
  [0, 0],
  [-3, 0],
  [3, 0],
  [0, -3],
  [0, 3],
]

/** Launch the follower from one start offset at one run speed; true when its first touchdown counts as arrival. */
function launch(a: NavNode, b: NavNode, ox: number, oy: number, speed: number): boolean | null {
  const m = settle(map, [a.pos[0] + ox, a.pos[1] + oy, a.pos[2]], 0)
  if (!m) return null // off the floor: a bot cannot stand there
  const f = newFollow([a.id, b.id])
  for (let t = 0; t < 400; t++) {
    const o = follow(g, f, m, probe)
    if (o.lost) return false
    if (o.done) return true
    stepPlayer(map.bsp, m, o.cmd, speed)
    if (m.waterLevel > 0) return false
  }
  return false
}

describe('jump edges as the follower takes them (slice 1 review)', () => {
  it('every jump edge lands on its first touchdown from the whole launch ring at every run speed', () => {
    const bad: string[] = []
    let jumps = 0
    for (const a of g.nodes as NavNode[])
      for (const e of a.edges) {
        if (!e.jump) continue
        jumps++
        const b = g.nodes[e.to] as NavNode
        let miss = 0
        let tried = 0
        for (const [ox, oy] of RING)
          for (const s of SPEEDS) {
            const r = launch(a, b, ox, oy, s)
            if (r === null) continue
            tried++
            if (!r) miss++
          }
        if (miss > 0) bad.push(`${a.id}->${b.id} missed ${miss}/${tried}`)
      }
    expect(jumps).toBeGreaterThan(50)
    expect(bad).toEqual([])
  }, 120000)
})
