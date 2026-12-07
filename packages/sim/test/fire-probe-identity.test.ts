import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { type FireSite, setFireProbe } from '../src/botfireprobe'
import { ORACLE_DEFAULT_PROFILE } from '../src/botprofile'
import { botHear } from '../src/botsense'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

afterEach(() => setFireProbe(null))

interface Ctx {
  g: Game
  rng: Rng
}
type Listener = (ctx: Ctx) => (s: FireSite) => void

/** Hash of the full state trace: every tick, every player: position, velocity, view yaw, command yaw, fire, ammo, health. Plus the next Rng draw. */
function trace(
  seed: number,
  ticks: number,
  listener: Listener | null,
): { hash: string; calls: number } {
  let calls = 0
  const g = new Game(loadArena(), seed)
  g.awaitingStart = false
  const rng = new Rng(seed)
  if (listener) {
    const inner = listener({ g, rng })
    setFireProbe((s) => {
      calls++
      inner(s)
    })
  } else setFireProbe(null)
  for (let i = 0; i < 6; i++) {
    g.addPlayer(i + 1, `t${i}`, 'T', true)
    g.addPlayer(i + 101, `ct${i}`, 'CT', true)
  }
  const h = createHash('sha256')
  for (let t = 0; t < ticks; t++) {
    for (const p of g.players.values()) botThink(g, p, rng, ORACLE_DEFAULT_PROFILE)
    botHear(g, g.step(), rng)
    for (const p of g.players.values()) {
      h.update(
        [
          p.id,
          p.alive,
          p.health,
          p.move.pos.join(','),
          p.move.vel.join(','),
          p.move.yaw,
          p.input.cmd.yaw,
          p.input.fire,
          p.guns[p.slot]?.ammo,
        ].join(':'),
      )
      h.update('|')
    }
  }
  h.update(String(rng.range(0, 1)))
  setFireProbe(null)
  return { hash: h.digest('hex'), calls }
}

// A listener that reads every field and mutates nothing.
const reader: Listener = () => (s) => {
  void [
    s.tick,
    s.bot,
    s.engaging,
    s.recogOk,
    s.attackDelayOk,
    s.surpriseOk,
    s.fireTimeOk,
    s.reloading,
    s.clipEmpty,
    s.scopeWait,
  ]
  void [
    s.aimYawErr,
    s.aimRange2d,
    s.onAim,
    s.viewYaw,
    s.aimYaw,
    s.spot?.[0],
    s.lead[0],
    s.aiming,
    s.fired,
    s.knifeAct,
  ]
}
const SEEDS = [3, 11]
const TICKS = 2500

it('same seed, same per-tick state trace with and without the fire probe', () => {
  for (const seed of SEEDS) {
    const off = trace(seed, TICKS, null)
    const on = trace(seed, TICKS, reader)
    expect(on.calls).toBeGreaterThan(0)
    expect(on.hash).toBe(off.hash)
  }
})

// Mutation proof: the identity check has teeth. Each listener below breaks the seam's contract in one way and must change the trace.
const mutants: Record<string, Listener> = {
  'consumes one rng draw': ({ rng }) => {
    let done = false
    return () => {
      if (!done) {
        rng.range(0, 1)
        done = true
      }
    }
  },
  'writes p.input':
    ({ g }) =>
    (s) => {
      const p = g.players.get(s.bot)
      if (p) p.input = { ...p.input, fire: !p.input.fire }
    },
  'changes m.fireAt':
    ({ g }) =>
    (s) => {
      const p = g.players.get(s.bot)
      const m = p && botMemOf(p)
      if (m) m.fireAt += 7
    },
}
for (const [name, mk] of Object.entries(mutants))
  it(`identity test fails for a probe that ${name}`, () => {
    const diverged = SEEDS.filter(
      (seed) => trace(seed, TICKS, mk).hash !== trace(seed, TICKS, null).hash,
    )
    expect(diverged.length, name).toBeGreaterThan(0)
  })

it('production code never references the fire probe seam setter', () => {
  const dir = join(__dirname, '..', 'src')
  const bad = readdirSync(dir)
    .filter((f) => f.endsWith('.ts') && f !== 'botfireprobe.ts')
    .filter((f) => /setFireProbe/.test(readFileSync(join(dir, f), 'utf8')))
  expect(bad).toEqual([])
})
