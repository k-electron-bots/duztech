import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { noticeAlways } from '../src/botnoticable'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Source-faithful (cs_bot.h:826 m_lookAheadAngle is written only in UpdatePathMovement, cs_bot_pathfind.cpp:1458, from state OnUpdate at the
// full think; each Upkeep runs SetLookAngles with the same stale angle, cs_bot_update.cpp:138). Reviewer item 1 (the view itself springs toward the held yaw, so it is not asserted constant): a roaming bot with no target holds the aim yaw across the Upkeep-only frames after an Update, with no per-Upkeep recompute
// (cs_bot_update.cpp:165-175 runs UpdateLookAngles toward the look angles set this Update). Mutant: recomputing the aim from the current heading on each Upkeep turns it red.
noticeAlways()
const prof = { skill: 0.5, aggression: 1, reactionTime: 0.2, attackDelay: 0, legacy: false }
function lone(seed: number) {
  const g = new Game(loadArena(), seed)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.step()
  g.freezeUntilTick = -4000
  g.phase = 'live'
  return { g, a: g.players.get(1) as Player }
}
describe('held aim yaw after an Update with no target', () => {
  it('the held aim yaw keeps the Update heading on the Upkeeps (frames 4 and 8) before the next Update', () => {
    let checked = 0
    let turned = 0
    let fixed = 0
    for (const seed of [5, 6, 7, 8]) {
      const { g, a } = lone(seed)
      const rng = new Rng(seed)
      const yaws: number[] = []
      const helds: number[] = []
      const full: boolean[] = []
      const steady: boolean[] = []
      let nf = botMemOf(a)?.cad?.nextFull
      for (let i = 0; i < 1500; i++) {
        botThink(g, a, rng, prof)
        const m = botMemOf(a)
        full.push(m?.cad?.nextFull !== nf)
        nf = m?.cad?.nextFull
        steady.push(!!m && m.look.spot === null && m.lookHeld === null && !m.aimTarget)
        yaws.push(a.input.cmd.yaw)
        helds.push(m?.held?.aimYaw ?? NaN)
        g.step()
      }
      for (let i = 1; i + 11 < yaws.length; i++) {
        if (!full[i] || !steady.slice(i, i + 12).every(Boolean)) continue
        if (Math.abs(yaws[i] - yaws[i - 1]) > 1) turned++
        // the held yaw is the heading this Update's path step computed (cs_bot_pathfind.cpp:1458), i.e. the final command yaw of the Update frame
        const wrapd = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180
        expect(Math.abs(wrapd(helds[i] - yaws[i]))).toBeLessThan(1e-6)
        fixed++
        for (let k = 1; k <= 11; k++) {
          expect(helds[i + k]).toBeCloseTo(helds[i], 6)
          checked++
        }
      }
    }
    expect(checked).toBeGreaterThan(100)
    expect(turned).toBeGreaterThan(0)
    expect(fixed).toBeGreaterThan(20)
  })
})
