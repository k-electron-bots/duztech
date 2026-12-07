import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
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
): { hash: string; calls: number; fired: number } {
  let calls = 0
  let fired = 0
  const g = new Game(loadArena(), seed)
  g.awaitingStart = false
  const rng = new Rng(seed)
  if (listener) {
    const inner = listener({ g, rng })
    setFireProbe((s) => {
      calls++
      if (s.fired) fired++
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
  return { hash: h.digest('hex'), calls, fired }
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
// Branches the identity scenario (default profile, 12 bots, 2500 ticks, seeds 3 and 11) does NOT execute: sniper carriers (sniper, scopeWait and
// sniperMoving never true), and knife fire (knifeAct stays null: 10 seeds x 8000 ticks were checked, none reached it). The probe arguments for those
// branches are the same pure locals (see the header of botfireprobe.ts), but the identity hash does not exercise them. Executed: engaging and
// non-engaging evaluations, fired and unfired, knife equipped, reloading, aim gate on and off.
const SEEDS = [3, 11]
const TICKS = 2500

it('same seed, same per-tick state trace with and without the fire probe', () => {
  for (const seed of SEEDS) {
    const off = trace(seed, TICKS, null)
    const on = trace(seed, TICKS, reader)
    expect(on.calls).toBeGreaterThan(0)
    expect(on.fired, 'some evaluation fired').toBeGreaterThan(0)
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

// Live references: the probe hands out copies of the aim spot and lead, so a listener that writes into them in place must leave the trace identical.
it('a probe that writes in place into s.spot and s.lead changes nothing (the probe gets copies)', () => {
  const writer: Listener = () => (s) => {
    if (s.spot) s.spot[0] += 1000
    s.lead[0] += 1000
    s.lead[1] += 1000
  }
  for (const seed of SEEDS)
    expect(trace(seed, TICKS, writer).hash).toBe(trace(seed, TICKS, null).hash)
})

// Seam guard: every src subdirectory, any mention of the seam outside botfireprobe.ts fails; bot.ts may hold only the one import line and the guarded call.
const SRC = join(__dirname, '..', 'src')
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') || p.endsWith('.tsx') ? [p] : []
  })
}
const SEAM = /botfireprobe|setFireProbe|fireSite/
const BOT_OK = [
  /^import \{ fireSite \} from '\.\/botfireprobe'$/,
  /^\s*if \(fireSite\)$/,
  /^\s*fireSite\(\{$/,
]
export function probeLeaks(files: Record<string, string>): string[] {
  return Object.entries(files)
    .filter(([f]) => !f.endsWith('botfireprobe.ts'))
    .filter(([f, t]) =>
      t
        .split('\n')
        .filter((l) => SEAM.test(l) && !comment(l))
        .some((l) => !(/(^|\/)bot\.ts$/.test(f) && BOT_OK.some((r) => r.test(l)))),
    )
    .map(([f]) => f)
}
const comment = (l: string) => /^\s*(\/\/|\*|\/\*)/.test(l)
it('production code never references the fire probe seam outside its module and the one guarded call in bot.ts', () => {
  const files: Record<string, string> = {}
  for (const f of walk(SRC)) files[f] = readFileSync(f, 'utf8')
  expect(Object.keys(files).length).toBeGreaterThan(50)
  expect(probeLeaks(files)).toEqual([])
})
it('mutant: the guard goes red on an aliased import in a nested file, a setter call, and a second use in bot.ts', () => {
  expect(
    probeLeaks({ 'src/a/b/x.ts': "import { setFireProbe as f } from '../../botfireprobe'" }),
  ).toHaveLength(1)
  expect(probeLeaks({ 'src/y.ts': 'setFireProbe(null)' })).toHaveLength(1)
  expect(probeLeaks({ 'src/z.ts': "import * as P from './botfireprobe'" })).toHaveLength(1)
  expect(
    probeLeaks({ 'src/bot.ts': "import { fireSite } from './botfireprobe'\nsetFireProbe(null)" }),
  ).toHaveLength(1)
  expect(
    probeLeaks({ 'src/bot.ts': "import { fireSite as g } from './botfireprobe'" }),
  ).toHaveLength(1)
  expect(
    probeLeaks({
      'src/bot.ts': "import { fireSite } from './botfireprobe'\n  if (fireSite)\n    fireSite({",
    }),
  ).toHaveLength(0)
})
