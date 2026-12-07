import { expect, it } from 'vitest'
import { follow, newFollow } from '../src/botnav'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer } from '../src/movement'
import { type NavNode, floorProbe, navFor } from '../src/nav'

/**
 * Every jump edge, run by the follower from its launch node with six small start velocities (up to 12u/s): how many land.
 * Reproduce on any branch with `pnpm --filter @duztech/sim exec vitest run test/nav-jump-tally.test.ts` (it prints TALLY).
 * Main before the void-fall fix and this branch give the same 7942 landed, 56 lost: the air correction only acts after a hit.
 * Re-baselined for row 1.228 (oracle .nav footprint): the graph keeps only jumps whose endpoints the
 * .nav's own areas and connections vouch for — 3124 landed, 2 lost, 0 other (was 7942/56/0).
 */
it('jump edge tally from the launch node does not regress (3124 land, 2 lost)', () => {
  const map = loadArena()
  const g = navFor(map)
  const probe = floorProbe(map)
  let done = 0
  let lost = 0
  let other = 0
  for (const n of g.nodes as NavNode[]) {
    for (const e of n.edges) {
      if (!e.jump) continue
      for (const v of [
        [0, 0],
        [5, 5],
        [-5, -7],
        [8, -8],
        [-10, 5],
        [0, 12],
      ]) {
        const m = newPlayerMove([...n.pos], 0)
        m.onGround = true
        m.vel = [v[0] as number, v[1] as number, 0]
        const f = newFollow([n.id, e.to])
        let end = 'timeout'
        for (let k = 0; k < 400; k++) {
          const o = follow(g, f, m, probe)
          stepPlayer(map.bsp, m, o.cmd, 230)
          if (o.lost) {
            end = 'lost'
            break
          }
          if (f.i >= f.path.length) {
            end = 'done'
            break
          }
          if (m.pos[2] < -300) {
            end = 'void'
            break
          }
        }
        if (end === 'done') done++
        else if (end === 'lost') lost++
        else other++
      }
    }
  }
  console.log('TALLY', JSON.stringify({ done, lost, other }))
  expect(done).toBeGreaterThanOrEqual(3124)
  expect(other).toBe(0)
}, 60000)
