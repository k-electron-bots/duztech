// Sim-side frame builder for the F10 cause table (test and measurement only, no sim behavior). It turns the fire-site probe
// (src/botfireprobe.ts: the exact inputs of each full-think fire evaluation) into DUZE/DUZON rows that the reference scorer port
// (support/f10-taxonomy.ts) consumes unchanged. One evaluation per full think (merged cadence: Update every 12 ticks, Upkeep every 4), so the
// carry-to-parent rule (a frame belongs to the last evaluation if it is within THINK = 0.15 s) works the same way on both sides.
import { botMemOf, botThink } from '../../src/bot'
import { HALF_HUMAN_WIDTH } from '../../src/botfire'
import { type FireSite, setFireProbe } from '../../src/botfireprobe'
import { ORACLE_DEFAULT_PROFILE } from '../../src/botprofile'
import { botHear } from '../../src/botsense'
import { Game } from '../../src/game'
import { loadArena } from '../../src/maps/arena'
import { Rng } from '../../src/rng'
import type { DuzeRow, DuzonRow, RunLog } from './f10-taxonomy'

// KNOWN GAPS vs the reference side (state them with any sim number):
//  - F6 (shield) is 0 by construction: the replica has no shield.
//  - The sniper scopeWait has no source exit code of its own; it is folded into F2 (sniper not still) and counted (SimCounters.scopeWaitAsF2).
//  - vis = wasEngaging && recogOk: the reaction queue is a stand-in (recogOk is not a FireWeaponAtEnemy gate; the source's SetEnemy models it).
//  - N1-N4 and F0 have no sim counterpart (att=1, disp=0, reacq=0 fixed): report them as the UNMAPPED share, never merged into F10 or F13.
//    The sim N2 share is therefore 0 by construction and is reported separately.
//  - exitCode fallback: `fired ? 13 : 10`. Any non-fire the earlier gates do not explain is mapped to code 10 (aim), so the F10 cause share can include non-fires with no
//    named gate. Read the F10off share as an upper bound on aim-caused non-fires, not a measured cause.
//  - Frame grid is 10 ms; the rig's StartFrame grid differs (the log-order DUZON join degenerates to same-frame here).
export const SIM_DT = 0.01

/**
 * The FireWeaponAtEnemy exit code of one evaluation, in the source's gate order (cs_bot_weapon.cpp, reference bot code):
 *  :36-43 no enemy (code 1); :45-52 sniper rifle not standing still (code 2); :54 timestamp (3), attack delay (4), surprise delay (5) in
 *  that && order; :57-59 shield (6, not modeled: the replica has no shield), reloading (7), clip empty (8), enemy visible (9, the sim only
 *  evaluates engaging bots so it never fires); :77 onTarget > aimTolerance, else the call ends at code 10; then friend in line (11, off:
 *  friendly fire is off in the rig), knife out of range (12, :101), PrimaryAttack/SecondaryAttack (13/14).
 * The sim's scopeWait (a sniper waiting for its zoom) has no source exit code of its own; the source gates it inside IsUsingSniperRifle /
 * IsNotMoving, so it maps to code 2 and is flagged by the caller's counter.
 */
export function exitCode(s: FireSite): { code: number; scopeWaitAsF2: boolean } {
  if (!s.engaging) return { code: 1, scopeWaitAsF2: false }
  if (s.sniper && s.sniperMoving) return { code: 2, scopeWaitAsF2: false }
  if (s.sniper && s.scopeWait) return { code: 2, scopeWaitAsF2: true }
  if (!s.fireTimeOk) return { code: 3, scopeWaitAsF2: false }
  if (!s.attackDelayOk) return { code: 4, scopeWaitAsF2: false }
  if (!s.surpriseOk) return { code: 5, scopeWaitAsF2: false }
  if (s.reloading) return { code: 7, scopeWaitAsF2: false }
  if (s.clipEmpty) return { code: 8, scopeWaitAsF2: false }
  if (!s.onAim) return { code: 10, scopeWaitAsF2: false }
  if (s.knife)
    return {
      code: s.knifeAct === 'secondary' ? 14 : s.knifeAct === 'primary' ? 13 : 12,
      scopeWaitAsF2: false,
    }
  return { code: s.fired ? 13 : 10, scopeWaitAsF2: false }
}

const deg = (r: number) => (r * 180) / Math.PI
export const tsOf = (tick: number) => (tick * SIM_DT).toFixed(4)

export interface SimCounters {
  evaluations: number
  gateMismatch: number // onT vs tol disagrees with the sim's own onAim result
  scopeWaitAsF2: number
  noSpot: number
  frames: number
}

/** One bot-run per seed, 6T+6CT, ORACLE_DEFAULT_PROFILE; frames from tick t0 to t1 (sim ticks are 10 ms: t=tick*0.01). */
export function simRun(seed: number, t0Tick: number, t1Tick: number, c: SimCounters): RunLog {
  const g = new Game(loadArena(), seed)
  g.awaitingStart = false
  const rng = new Rng(seed)
  for (let i = 0; i < 6; i++) {
    g.addPlayer(i + 1, `t${i}`, 'T', true)
    g.addPlayer(i + 101, `ct${i}`, 'CT', true)
  }
  const duze: DuzeRow[] = []
  const duzon = new Map<number, DuzonRow>() // bot -> the DUZON printed this tick (joined to that tick's row, log order degenerate: no StartFrame lag)
  const last = new Map<
    number,
    {
      tick: number
      code: number
      aiming: boolean
      aimYaw: number
      spotYaw: number
      recogOk: boolean
    }
  >()
  const evalNow = new Set<number>()
  const lastOnRow = new Map<number, DuzonRow>()
  setFireProbe((s: FireSite) => {
    c.evaluations++
    const { code, scopeWaitAsF2 } = exitCode(s)
    if (scopeWaitAsF2) c.scopeWaitAsF2++
    last.set(s.bot, {
      tick: s.tick,
      code,
      aiming: s.aiming,
      aimYaw: s.aimYaw,
      spotYaw: 0,
      recogOk: s.recogOk,
    })
    evalNow.add(s.bot)
    const rec = last.get(s.bot)
    if (!rec) return
    // DUZON at the onTarget site: only when the call reached the aim gate (code 10, or a fire/knife exit past it).
    if (code >= 10 && s.spot) {
      const p = g.players.get(s.bot)
      if (p) {
        const dx = s.spot[0] + s.lead[0] - p.move.pos[0]
        const dy = s.spot[1] + s.lead[1] - p.move.pos[1]
        const sy = deg(Math.atan2(dy, dx))
        rec.spotYaw = sy
        const half = s.sniper ? HALF_HUMAN_WIDTH : 2 * HALF_HUMAN_WIDTH
        const tol = Math.cos(Math.atan(half / s.aimRange2d))
        const onT = s.aimRange2d > 0 ? Math.cos((s.aimYawErr * Math.PI) / 180) : 0
        if (onT > tol !== s.onAim) c.gateMismatch++
        duzon.set(s.bot, { vy: s.viewYaw, sy, onT, tol, rng: s.aimRange2d })
      }
    } else if (code >= 10) c.noSpot++
  })
  try {
    for (let tick = 0; tick < t1Tick; tick++) {
      evalNow.clear()
      duzon.clear()
      for (const p of g.players.values()) botThink(g, p, rng, ORACLE_DEFAULT_PROFILE)
      botHear(g, g.step(), rng)
      if (tick < t0Tick) continue
      for (const p of g.players.values()) {
        const m = botMemOf(p)
        const l = last.get(p.id)
        if (!p.alive || !m || !l) continue
        // vis: the bot holds an enemy it has seen past the reaction stand-in (the source's IsEnemyVisible after the queue yields).
        if (!(m.wasEngaging && l.recogOk)) continue
        c.frames++
        const called = evalNow.has(p.id)
        const on = called ? (duzon.get(p.id) ?? null) : null
        const lastOn = lastOnRow.get(p.id)
        if (on) lastOnRow.set(p.id, on)
        duze.push({
          ts: tsOf(tick),
          t: tick * SIM_DT,
          bot: p.id,
          disp: 0,
          vis: 1,
          att: 1,
          calls: called ? 1 : 0,
          code: l.code,
          onT: (on ?? lastOn)?.onT ?? 0,
          tol: (on ?? lastOn)?.tol ?? 0,
          rng: (on ?? lastOn)?.rng ?? 0,
          age: (tick - l.tick) * SIM_DT,
          reacq: 0,
          vyaw: p.move.yaw,
          aiming: l.aiming ? 1 : 0,
          lookYaw: l.aimYaw,
          spotYaw: l.spotYaw,
          on,
        })
      }
    }
  } finally {
    setFireProbe(null)
  }
  return { duze }
}
