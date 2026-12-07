import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { botThink } from '../src/bot'
import { ORACLE_DEFAULT_PROFILE } from '../src/botprofile'
import { botHear } from '../src/botsense'
import { type FireSite, setFireProbe } from '../src/botfireprobe'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

afterEach(() => setFireProbe(null))

// The fire probe is a read-only test seam: attaching a listener must not change a single bit of the simulation.
function trace(
  seed: number,
  ticks: number,
  probe: boolean,
): { hash: string; calls: number; rngNext: number } {
  let calls = 0
  if (probe)
    setFireProbe((s: FireSite) => {
      calls++
      // read every field (a listener that only counts could hide a getter side effect)
      void [
        s.tick,
        s.bot,
        s.engaging,
        s.aimYawErr,
        s.aimRange2d,
        s.onAim,
        s.viewYaw,
        s.aimYaw,
        s.spot?.[0],
        s.lead[0],
        s.aiming,
        s.fired,
      ]
    })
  else setFireProbe(null)
  const g = new Game(loadArena(), seed)
  g.awaitingStart = false
  const rng = new Rng(seed)
  for (let i = 0; i < 6; i++) {
    g.addPlayer(i + 1, `t${i}`, 'T', true)
    g.addPlayer(i + 101, `ct${i}`, 'CT', true)
  }
  const parts: string[] = []
  for (let t = 0; t < ticks; t++) {
    for (const p of g.players.values()) botThink(g, p, rng, ORACLE_DEFAULT_PROFILE)
    botHear(g, g.step(), rng)
    if (t % 25 === 0)
      for (const p of g.players.values())
        parts.push(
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
  }
  return { hash: parts.join('|'), calls, rngNext: rng.range(0, 1) }
}

it('same seed, same state trace with and without the fire probe', () => {
  for (const seed of [3, 11]) {
    const off = trace(seed, 2500, false)
    const on = trace(seed, 2500, true)
    expect(on.calls).toBeGreaterThan(0)
    expect(on.hash).toBe(off.hash)
    expect(on.rngNext).toBe(off.rngNext)
  }
})

it('production code never references the fire probe seam setter', () => {
  const dir = join(__dirname, '..', 'src')
  const bad = readdirSync(dir)
    .filter((f) => f.endsWith('.ts') && f !== 'botfireprobe.ts')
    .filter((f) => /setFireProbe/.test(readFileSync(join(dir, f), 'utf8')))
  expect(bad).toEqual([])
})
