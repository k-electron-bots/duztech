import { writeFileSync } from 'node:fs'
import { describe, it } from 'vitest'
import { aimGateForClass, botMemOf, botThink } from '../src/bot'
import { ORACLE_DEFAULT_PROFILE } from '../src/botprofile'
import { botHear } from '../src/botsense'
import { Game, type GameEvent } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

// Sampler, not a gate (skipped unless FIRE_CAUSE=1): the sim side of the oracle per-frame fire-cause split
// (docs/oracle-visible-fire-cause.md, #673), same episode definition as #646: alive bot, maximal run of visible frames starting at a
// rising edge, window ticks 3000-15000 per seed. Visible = m.wasEngaging (visible and past the recognition queue, the oracle's IsEnemyVisible).
// One cause per visible frame, in the oracle's order: fired (F13), fire timestamp not elapsed (F3), reloading (F7), clip empty (F8),
// reaction/attack-delay wait (N2, and the oracle's F4/F5 are folded in), then F10 when the aim gate fails, else "other".
// Yaw error = |view yaw - yaw to the enemy origin| (the aim spot differs by a few degrees); tolerance = aimGateForClass on that error.
//   FIRE_CAUSE=1 SEEDS=20 [OUT=/tmp/fc.json] npx vitest run test/fire-cause-sampler.test.ts
const PROF = ORACLE_DEFAULT_PROFILE
const wrap = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180
const med = (a: number[]) =>
  a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null
describe.skipIf(!process.env.FIRE_CAUSE)('fire cause sampler', () => {
  it('measures', () => {
    const seeds = Number(process.env.SEEDS ?? 20)
    const sec: Record<string, number> = {}
    const errAll: number[] = []
    const errBy: Record<string, number[]> = { '<400': [], '400-799': [], '800+': [] }
    const offBy: Record<string, number> = {}
    const errState: Record<string, number[]> = {}
    let total = 0
    let episodes = 0
    let offFrames = 0
    for (let seed = 1; seed <= seeds; seed++) {
      const g = new Game(loadArena(), seed)
      g.awaitingStart = false
      const rng = new Rng(seed)
      for (let i = 0; i < 6; i++) {
        g.addPlayer(i + 1, `t${i}`, 'T', true)
        g.addPlayer(i + 101, `ct${i}`, 'CT', true)
      }
      const was = new Map<number, boolean>()
      for (let t = 0; t < 15000; t++) {
        for (const p of g.players.values()) botThink(g, p, rng, PROF)
        const ev: GameEvent[] = g.step()
        botHear(g, ev, rng)
        if (t < 3000) continue
        for (const p of g.players.values()) {
          const m = botMemOf(p)
          const v = !!(p.alive && m?.wasEngaging)
          if (v && !was.get(p.id)) episodes++
          was.set(p.id, v)
          if (!v || !m || !m.lastFoe) continue
          total += 0.01
          const gun = p.guns[p.slot]
          const foe = m.lastFoe
          const dx = foe.move.pos[0] - p.move.pos[0]
          const dy = foe.move.pos[1] - p.move.pos[1]
          const r2 = Math.hypot(dx, dy)
          const err = Math.abs(wrap((Math.atan2(dy, dx) * 180) / Math.PI - p.input.cmd.yaw))
          const on = aimGateForClass(err, r2, gun ? weapon(gun.weaponId).cls : undefined)
          let c: string
          if (p.input.fire) c = 'F13 fired'
          else if (g.tick <= m.fireAt) c = 'F3 fire timestamp not elapsed'
          else if (gun && gun.reloadDoneTick) c = 'F7 reloading'
          else if (gun && gun.ammo === 0) c = 'F8 clip empty'
          else if (g.tick - m.seenSince <= Math.round((PROF.reactionTime + PROF.attackDelay) * 100))
            c = 'N2 reaction/attack-delay wait'
          else if (!on) c = 'F10 clear shot, off target'
          else c = 'other (on target, no fire)'
          sec[c] = (sec[c] ?? 0) + 0.01
          if (!on) {
            offFrames++
            const rk = r2 < 400 ? '<400' : r2 < 800 ? '400-799' : '800+'
            errAll.push(err)
            errBy[rk]?.push(err)
            const st =
              m.attack.retreatUntil > g.tick ? 'retreating' : m.chase.pos ? 'chasing' : 'fight'
            offBy[st] = (offBy[st] ?? 0) + 1
            const arr = errState[st] ?? []
            arr.push(err)
            errState[st] = arr
          }
        }
      }
    }
    const out = {
      seeds,
      episodes,
      visibleSeconds: +total.toFixed(1),
      sharePct: Object.fromEntries(
        Object.entries(sec).map(([k, v]) => [k, +((100 * v) / total).toFixed(1)]),
      ),
      offTargetFrames: offFrames,
      medianErrDeg: med(errAll),
      medianErrByRange: Object.fromEntries(Object.entries(errBy).map(([k, v]) => [k, med(v)])),
      offShareByState: Object.fromEntries(
        Object.entries(offBy).map(([k, v]) => [k, +((100 * v) / offFrames).toFixed(1)]),
      ),
      medianErrByState: Object.fromEntries(Object.entries(errState).map(([k, v]) => [k, med(v)])),
    }
    console.log(JSON.stringify(out, null, 1))
    if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(out, null, 1))
  }, 1800000)
})
