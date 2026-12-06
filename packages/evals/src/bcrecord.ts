/**
 * Test-only behavior-cloning data recorder. Runs the existing bots in-process (no sockets, no wall clock) and records
 * (observation features, action) pairs once per snapshot, the same cadence an agent decides at. The observation comes
 * through the same gating as a policy's (obs.ts), so a cloned policy never learns from information it will not have.
 * Cmds are read from the bots' own input after each tick; nothing in the room or sim is changed.
 */
import type { ServerMsg } from '@duztech/protocol'
import { Room } from '@duztech/room'
import { type UserCmd, loadArena } from '@duztech/sim'
import { AdapterState, simTerrain } from './duztech-adapter'
import { observe, rayVisibility } from './obs'
import { FEATURES, MAX_TURN_DEG, OUTPUTS, features, rng } from './policy'

type Snap = Extract<ServerMsg, { t: 'snap' }>
export interface Sample {
  x: number[]
  y: number[]
  /** Loss weight, default 1. Raised near ledges and water so recovery states count. */
  w?: number
}

/** Weight of a sample whose observation shows a drop or water (any drop scalar > 0.2, or any water ahead or here). */
export const HAZARD_WEIGHT = 4
/** Terrain tail of the feature vector (OBS v3): selfWater, aheadWater, dropF, dropR, dropB, dropL. */
const terrainTail = (x: number[]) => {
  const [sw = 0, aw = 0, f = 0, r = 0, b = 0, l = 0] = x.slice(-6)
  return { sw, aw, f, r, b, l }
}
/**
 * Label rule (judge-allowed, v3): a deterministic function of the recorded observation only. When the floor falls
 * away by at least `minDrop` in any probe direction, the label becomes "step away from the drop": forward -1 if the
 * drop is ahead (+1 if only behind), side -1 (left) if the drop is on the right (+1 if only on the left), no fire
 * or jump, no turn. Everything else keeps the bot's own label. The rule applies to every sample the same way and is
 * recorded in the weights file.
 */
export const avoidDropRule =
  (minDrop: number) =>
  (x: number[], y: number[]): number[] => {
    const t = terrainTail(x)
    if (Math.max(t.f, t.r, t.b, t.l) < minDrop) return y
    const o = [...y]
    o[0] = t.f >= minDrop ? -1 : t.b >= minDrop ? 1 : 0
    o[1] = t.r >= minDrop ? -1 : t.l >= minDrop ? 1 : 0
    o[2] = 0
    o[4] = 0
    o[5] = 0
    return o
  }
export const avoidDropName = (minDrop: number) =>
  `avoid-drop>=${minDrop} (v3, any probe): move away from the drop (F->back, R->left, B->forward, L->right), no turn, fire 0, jump 0`

/**
 * Motion-gated variant (judge-allowed, same constraints): only the axis that is carrying the agent toward a drop is
 * overridden. Body-frame velocity is features 0 (forward) and 1 (right), scaled by 250; "toward" means a component
 * above MOTION_TOWARD (0.2 = 50 u/s) in the direction of a probe with drop >= minDrop. The overridden axis is
 * labeled to move away (forward -1/+1, side -1/+1); everything else keeps the bot's label, including aim and fire.
 */
export const MOTION_TOWARD = 0.2
export const avoidDropMotionRule =
  (minDrop: number) =>
  (x: number[], y: number[]): number[] => {
    const t = terrainTail(x)
    const vf = x[0] ?? 0
    const vr = x[1] ?? 0
    const o = [...y]
    if ((t.f >= minDrop && vf > MOTION_TOWARD) || (t.b >= minDrop && vf < -MOTION_TOWARD))
      o[0] = vf > 0 ? -1 : 1
    if ((t.r >= minDrop && vr > MOTION_TOWARD) || (t.l >= minDrop && vr < -MOTION_TOWARD))
      o[1] = vr > 0 ? -1 : 1
    return o
  }
export const avoidDropMotionName = (minDrop: number) =>
  `avoid-drop-motion>=${minDrop} (v3): when moving toward a probe with a drop, label that axis move-away; other outputs keep the bot label`

export const isHazard = (x: number[]): boolean => {
  const t = terrainTail(x)
  return Math.max(t.f, t.r, t.b, t.l) > 0.2 || t.aw > 0 || t.sw > 0
}

const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180
const clamp = (x: number) => Math.max(-1, Math.min(1, x))

export interface RecordOpts {
  seed: number
  ticks: number
  /** Bot difficulty 0..3. */
  difficulty?: number
  /**
   * DART-style action noise. Per bot and tick, chance of starting a burst of `noiseLen` ticks in which the EXECUTED
   * command walks forward while turning at a fixed random rate. The label stays the bot's own clean command, so the
   * data covers states a noisy or imperfect agent reaches (ledges, water) with the bot's recovery as the answer.
   * 0 or unset: no noise. Test-only; the bots, room and sim are untouched (the game's step is wrapped on the instance).
   */
  noise?: number
  noiseLen?: number
}

export function recordBotMatch(o: RecordOpts): Sample[] {
  const map = loadArena()
  const world = map.world
  const terrain = simTerrain(map)
  const room = new Room('RECRD', o.seed, () => 0)
  let snap: Snap | null = null
  const hid = room.join('recorder', {
    send: (m: ServerMsg) => {
      if (m.t === 'snap') snap = m
    },
  })
  if (hid === null) throw new Error('recorder could not join')
  room.setTeamMax(6)
  room.setTeam(hid, 'T')
  room.setFillBots(true)
  if (o.difficulty !== undefined) room.setBotDifficulty(o.difficulty)
  const adapters = new Map<number, AdapterState>()
  const prev = new Map<number, { yaw: number; pitch: number }>()
  // Clean bot command captured just before each step, and the noise burst state per bot.
  const clean = new Map<
    number,
    { cmd: UserCmd; fire: boolean; reload: boolean; scope: boolean; slot: number }
  >()
  const burst = new Map<number, { left: number; rate: number }>()
  const nr = rng(o.seed ^ 0x5eed)
  const g = room.game
  const step = g.step.bind(g)
  g.step = () => {
    for (const p of g.players.values()) {
      if (!p.bot || !p.alive) continue
      const c = p.input.cmd
      clean.set(p.id, {
        cmd: { ...c },
        fire: p.input.fire,
        reload: p.input.reload,
        scope: p.input.scope,
        slot: p.input.slot,
      })
      if (!o.noise) continue
      let b = burst.get(p.id)
      if (!b && nr() < o.noise) {
        b = { left: o.noiseLen ?? 30, rate: (nr() < 0.5 ? -1 : 1) * (0.5 + nr() * 2.5) }
        burst.set(p.id, b)
      }
      if (b) {
        p.input.cmd = { ...c, forward: 1, side: 0, yaw: c.yaw + b.rate }
        if (--b.left <= 0) burst.delete(p.id)
      }
    }
    return step()
  }
  const out: Sample[] = []
  let lastTick = -1
  for (let t = 0; t < o.ticks; t++) {
    room.tick()
    // Keep the recorder seat alive in the room's silence check: the room clock is a constant 0, so no timeout fires.
    const s = snap as Snap | null
    if (!s || s.tick === lastTick || s.waiting || s.tick < s.freezeUntil) continue
    lastTick = s.tick
    for (const p of s.players) {
      if (!p.bot) continue
      const ad = adapters.get(p.id) ?? new AdapterState(terrain)
      adapters.set(p.id, ad)
      const view = ad.view(p.id, s) // always advance so sound state changes are seen
      const gp = room.game.players.get(p.id)
      if (!p.alive || !gp) {
        prev.delete(p.id)
        continue
      }
      const lab = clean.get(p.id)
      if (!lab) continue
      const cmd = lab.cmd
      const before = prev.get(p.id)
      // The previous EXECUTED view (noised when a burst ran), so the label is the turn the bot wants from where we are.
      prev.set(p.id, { yaw: gp.input.cmd.yaw, pitch: gp.input.cmd.pitch })
      if (!before) continue
      const dyaw = wrap(cmd.yaw - before.yaw)
      const dpitchUp = -(cmd.pitch - before.pitch) // protocol pitch is positive down
      const slot = lab.slot === 2 ? 1 : lab.slot === 3 ? 2 : 0
      const y = new Array<number>(OUTPUTS).fill(0)
      y[0] = clamp(cmd.forward)
      y[1] = clamp(cmd.side)
      y[2] = clamp(dyaw / MAX_TURN_DEG)
      y[3] = clamp(dpitchUp / MAX_TURN_DEG)
      y[4] = lab.fire ? 1 : 0
      y[5] = cmd.jump ? 1 : 0
      y[6] = cmd.duck ? 1 : 0
      y[7] = lab.reload ? 1 : 0
      y[8] = lab.scope ? 1 : 0
      y[9 + slot] = 1
      const x = features(observe(rayVisibility(world, view.players), view))
      if (x.length !== FEATURES) throw new Error('feature length drift')
      out.push(isHazard(x) ? { x, y, w: HAZARD_WEIGHT } : { x, y })
    }
  }
  return out
}
