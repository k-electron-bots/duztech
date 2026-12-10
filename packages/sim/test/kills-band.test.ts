import { expect, it } from 'vitest'
import { botThink } from '../src/bot'
import { ORACLE_DEFAULT_PROFILE } from '../src/botprofile'
import { noticeConfig } from '../src/botnoticable'
import { botHear } from '../src/botsense'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Named bar (#735, stock exchange): stock kills per alive bot-minute 1.69-2.17 per run, the ORIGINAL bar, kept as the assert. ONE scenario for
// sim-vs-stock numbers: the default profile (ORACLE_DEFAULT_PROFILE), 12 bots, seeds 1-20, window ticks 3000-15000 (the stock t30-150 s),
// botHear on the shared step events, module defaults (no noticeAlways), as the fire samplers. Status: plain it, in band (1.738, 483 kills, at the footstep fix: bot step sounds restored to the stock rate by draining the step timer by the command msec, so hearing and engagement changed; the bar did not move). A point inside a band whose stock cluster mean is 1.78 (SE 0.136), not a claim of a match. 1.631 (468 kills, MISS) is SUPERSEDED. History at the same 20 seeds: 1.666 at d1d4c30 (MISS), 1.739 with the 100 u pass-by overshoot cap (inside the band, near its lower edge), 1.631 (468 kills) at the held-yaw fix. 1.807 (532 kills) at 419a844 (#971 moved it, still in band, unnoticed). 1.678 (505 kills, MISS) at 1e3acd9 after the #973 semi counter port; 1.792 (506 kills) at the moving-airborne flinch port (in band, by cascade). 1.697 (465 kills) at #978 (the airborne gait hold port, in band by cascade, 0.007 above the 1.69 edge, not a fix and not parity). 1.702 (474 kills) at #984 (the ducked live crouch pose, in band by cascade, 0.012 above the 1.69 edge, not a fix and not parity). The earlier values 1.589 (33f66d0), 1.620 (fb2c173), 1.666 and 1.739 are SUPERSEDED. Stock reference only, INFORMATIONAL and not an assert: r1-r8 per-run range 1.04-2.27, cluster mean 1.78
// (sd 1.33, SE 0.136). The sim is within that wider range, which is low-power evidence, not parity.
// MUST NOT import or call noticeAlways: that is a test convenience, not stock. The same 20 seeds give 1.589 live and 1.715 under noticeAlways
// (+0.13 kills per alive bot-minute, MEASURED), so a stock comparison is only valid on live notice. The guard below is a plain `it`, mutant-proven.
it('guard: live notice mode is on (noticeAlways is never set in this file)', () => {
  expect(noticeConfig.always).toBe(false)
})

// The bar is a priori and UNCHANGED. In band at 5ab3b0b by cascade, no bot change; two
// oracle-correct sim ports moved the point 1.807, 1.678, 1.792 (a 20-seed point whose own halves
// swing 0.05, stock SE 0.136). MISS history: 1.678 (505 kills) at 1e3acd9 after the oracle-correct
// semi counter port (#973), mechanism in row 1.355; back in band at the moving-airborne flinch
// port by cascade, NOT by a fix. 1.697 (465 kills) at #978 (airborne gait hold), in band by cascade,
// 0.007 above the 1.69 edge; not a fix and not parity. 1.702 (474 kills) at #984 (ducked live crouch pose),
// in band by cascade, 0.012 above the 1.69 edge; not a fix and not parity. A red here is a cascade re-read,
// not a regression.
it('kills per alive bot-minute sit in the original stock band 1.69-2.17 (#735), single scenario: 1.738 in band', () => {
  let kills = 0
  let aliveTicks = 0
  for (let seed = 1; seed <= 20; seed++) {
    const g = new Game(loadArena(), seed)
    g.awaitingStart = false
    const rng = new Rng(seed)
    for (let i = 0; i < 6; i++) {
      g.addPlayer(i + 1, `t${i}`, 'T', true)
      g.addPlayer(i + 101, `ct${i}`, 'CT', true)
    }
    for (let t = 0; t < 15000; t++) {
      for (const p of g.players.values()) botThink(g, p, rng, ORACLE_DEFAULT_PROFILE)
      const ev = g.step()
      botHear(g, ev, rng)
      if (t < 3000) continue
      for (const e of ev) if (e.t === 'kill') kills++
      for (const p of g.players.values()) if (p.alive) aliveTicks++
    }
  }
  const perBotMin = kills / (aliveTicks / 100 / 60)
  console.log(
    `single scenario: ${perBotMin.toFixed(3)} kills per alive bot-minute (original bar 1.69-2.17; informational stock r1-r8 range 1.04-2.27, mean 1.78), ${kills} kills`,
  )
  expect(perBotMin).toBeGreaterThanOrEqual(1.69)
  expect(perBotMin).toBeLessThanOrEqual(2.17)
}, 300000)
