import { describe, expect, it } from 'vitest'
import { botThink } from '../src/bot'
import { newRoam, pickWaypoint, roamPlan, roamStep } from '../src/botroam'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer } from '../src/movement'
import { type NavNode, navFor } from '../src/nav'
import { Rng } from '../src/rng'

const map = loadArena()
const g = navFor(map)

/** Roam alone for `minutes` of sim time at 60 Hz; returns visited waypoint share and the fall count. */
function tour(seed: number, minutes: number) {
  const plan = roamPlan(g)
  const spawn = map.spawns.T[seed % map.spawns.T.length] as [number, number, number]
  const m = newPlayerMove([...spawn], 0)
  const mem = newRoam(map)
  const rng = new Rng(seed)
  const visited = new Set<number>()
  let tick = 0
  for (; tick < minutes * 3600; tick++) {
    const cmd = roamStep(map, m, mem, tick, rng)
    if (!cmd) break
    stepPlayer(map.bsp, m, cmd, 230)
    if (m.onGround)
      for (const w of plan.waypoints) {
        const n = g.nodes[w] as NavNode
        if (
          Math.hypot(n.pos[0] - m.pos[0], n.pos[1] - m.pos[1]) < 64 &&
          Math.abs(n.pos[2] - m.pos[2]) < 24
        )
          visited.add(w)
      }
  }
  const hit = plan.waypoints.filter((w) => visited.has(w)).length
  return { share: hit / plan.waypoints.length, waypoints: plan.waypoints.length, hit, m, tick }
}

describe('roam (slice 2)', () => {
  it('waypoints are spread over the arena and avoid lips ', () => {
    const plan = roamPlan(g)
    expect(plan.waypoints.length).toBeGreaterThan(100)
    const risky = new Set<number>()
    for (const n of g.nodes)
      for (const e of n.edges)
        if (e.risky) {
          risky.add(n.id)
          risky.add(e.to)
        }
    for (const w of plan.waypoints) {
      expect(risky.has(w)).toBe(false)
    }
    const xs = plan.waypoints.map((w) => (g.nodes[w] as NavNode).pos[0])
    expect(Math.min(...xs)).toBeLessThan(-2400) // reaches the far (CT) half
    expect(Math.max(...xs)).toBeGreaterThan(-1200) // and the T half
  })

  // Measured (3 seeds, 5 sim minutes alone from a T spawn): 39%, 54%, 46% of waypoints. The floor sits below the minimum.
  it('a lone bot tours at least 33% of the waypoints in 5 simulated minutes and never leaves the floor graph', () => {
    for (const seed of [1, 2, 3]) {
      const r = tour(seed, 5)
      // Row 1.223: a goal in the other .nav component ends in the channel (the reference bot walks straight to it), so a tour
      // either runs the full time dry or ends wet inside the channel band; it never stalls anywhere else.
      if (r.tick === 5 * 3600) {
        expect(r.share).toBeGreaterThanOrEqual(0.33)
        expect(r.m.waterLevel).toBe(0)
      } else {
        expect(r.m.waterLevel).toBeGreaterThan(0)
        expect(r.m.pos[0]).toBeGreaterThan(-1925)
        expect(r.m.pos[0]).toBeLessThan(-1650)
      }
    }
  }, 60000)

  it('different seeds take different tours', () => {
    const a = tour(1, 2).m.pos
    const b = tour(2, 2).m.pos
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(50)
  })

  it('prefers places it has not been to lately', () => {
    const plan = roamPlan(g)
    const mem = newRoam(map)
    const fresh = new Set(plan.waypoints.slice(0, 12))
    for (const w of plan.waypoints) if (!fresh.has(w)) mem.seen.set(w, 1000)
    const rng = new Rng(9)
    const from = g.nearest(map.spawns.T[0] as [number, number, number], 40)
    let hits = 0
    for (let i = 0; i < 300; i++) if (fresh.has(pickWaypoint(g, plan, from, mem, 1001, rng))) hits++
    // 12 of ~167 waypoints are fresh: uniform picking would land there about 7% of the time.
    expect(hits / 300).toBeGreaterThan(0.3)
  })

  it('a lone bot driven by botThink roams the arena (no enemy, no fixed goal)', () => {
    const plan = roamPlan(g)
    let sum = 0
    for (let seed = 5; seed < 21; seed++) {
      const game = new Game(map, 5)
      game.awaitingStart = false
      game.addPlayer(1, 't', 'T', true)
      const p = game.players.get(1) as Player
      const rng = new Rng(seed)
      const visited = new Set<number>()
      for (let t = 0; t < 3 * 3600; t++) {
        botThink(game, p, rng, 0.6)
        game.step()
        if (t % 6 === 0 && p.move.onGround)
          for (const w of plan.waypoints) {
            const n = g.nodes[w] as NavNode
            if (
              Math.hypot(n.pos[0] - p.move.pos[0], n.pos[1] - p.move.pos[1]) < 64 &&
              Math.abs(n.pos[2] - p.move.pos[2]) < 24
            )
              visited.add(w)
          }
      }
      sum += visited.size / plan.waypoints.length
    }
    // Measured over 80 rng seeds: a lone bot visits 28% of waypoints (main 29%, so look-around costs nothing measurable). One seed varies 17 to 37%, so this is the mean of 16 seeds; with roaming disabled 15%.
    expect(sum / 16).toBeGreaterThan(0.2)
  }, 60000)

  // Status MISS, tracked as it.fails so it is not dropped. Bar set a priori (judge, 12-07): pooled 32-seed mean >= 0.252, within 10% of the
  // pre-B 0.28. Measured at real cadence: 0.2393 (SE 0.0105) at 5f14ed5 with the node pass-by rule, seeds 5-36 (0.2215, SE 0.0108 at b3b09f3 without it, SUPERSEDED). The pin above (> 0.2, 16 seeds) is PASS-THIN (lower 95% bound 0.2003).
  // Candidate residual causes: the [U] 0.4 creep launch settle, the stuck monitor per Update, the unstick hop stamp, replans per bot-minute.
  it.fails('roam reach under real cadence vs pre-B (32 seeds, mean >= 0.252)', () => {
    const plan = roamPlan(g)
    let sum = 0
    for (let seed = 5; seed < 37; seed++) {
      const game = new Game(map, 5)
      game.awaitingStart = false
      game.addPlayer(1, 't', 'T', true)
      const p = game.players.get(1) as Player
      const rng = new Rng(seed)
      const visited = new Set<number>()
      for (let t = 0; t < 3 * 3600; t++) {
        botThink(game, p, rng, 0.6)
        game.step()
        if (t % 6 === 0 && p.move.onGround)
          for (const w of plan.waypoints) {
            const n = g.nodes[w] as NavNode
            if (
              Math.hypot(n.pos[0] - p.move.pos[0], n.pos[1] - p.move.pos[1]) < 64 &&
              Math.abs(n.pos[2] - p.move.pos[2]) < 24
            )
              visited.add(w)
          }
      }
      sum += visited.size / plan.waypoints.length
    }
    expect(sum / 32).toBeGreaterThanOrEqual(0.252)
  }, 120000)

  it('when the follower reports no route, roam drops the target, marks it and picks another next tick', () => {
    const spawn = map.spawns.T[0] as [number, number, number]
    const m = newPlayerMove([...spawn], 0)
    const mem = newRoam(map)
    const rng = new Rng(5)
    roamStep(map, m, mem, 0, rng)
    const first = mem.target
    expect(first).toBeGreaterThanOrEqual(0)
    const agent = mem.agent as NonNullable<typeof mem.agent>
    agent.ok = false
    agent.retry = 0
    roamStep(map, m, mem, 10, rng)
    expect(mem.agent).toBeNull()
    expect(mem.target).toBe(-1)
    expect(mem.seen.get(first)).toBe(10)
    roamStep(map, m, mem, 11, rng)
    expect(mem.agent).not.toBeNull()
    expect(mem.target).toBeGreaterThanOrEqual(0)
  })
})

describe('roam keeps a jump edge in flight (void falls)', () => {
  it('a goal that moves mid-jump does not restart the follower; it is taken up after the jump', () => {
    const plan = roamPlan(g)
    const pos = (w: number) => (g.nodes[w] as NavNode).pos
    const far = plan.waypoints.filter(
      (w) =>
        Math.hypot(
          pos(w)[0] - pos(plan.waypoints[0] as number)[0],
          pos(w)[1] - pos(plan.waypoints[0] as number)[1],
        ) > 400,
    )
    const [a, c, b] = [plan.waypoints[0] as number, far[0] as number, far[far.length - 1] as number]
    const m = newPlayerMove([...pos(c)], 0)
    const mem = newRoam(map)
    const rng = new Rng(1)
    roamStep(map, m, mem, 0, rng, a)
    const first = mem.agent
    expect(mem.target).toBe(a)
    ;(mem.agent as NonNullable<typeof mem.agent>).f.jt = 3 // mid jump
    roamStep(map, m, mem, 1, rng, b)
    expect(mem.agent).toBe(first)
    expect(mem.target).toBe(a)
    ;(mem.agent as NonNullable<typeof mem.agent>).f.jt = -1 // landed
    roamStep(map, m, mem, 2, rng, b)
    expect(mem.target).toBe(b)
  })
})
