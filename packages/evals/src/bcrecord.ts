/**
 * Test-only behavior-cloning data recorder. Runs the existing bots in-process (no sockets, no wall clock) and records
 * (observation features, action) pairs once per snapshot, the same cadence an agent decides at. The observation comes
 * through the same gating as a policy's (obs.ts), so a cloned policy never learns from information it will not have.
 * Cmds are read from the bots' own input after each tick; nothing in the room or sim is changed.
 */
import type { ServerMsg } from '@duztech/protocol'
import { Room } from '@duztech/room'
import { loadArena } from '@duztech/sim'
import { AdapterState, simTerrain } from './duztech-adapter'
import { observe, rayVisibility } from './obs'
import { FEATURES, MAX_TURN_DEG, OUTPUTS, features } from './policy'

type Snap = Extract<ServerMsg, { t: 'snap' }>
export interface Sample {
  x: number[]
  y: number[]
}

const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180
const clamp = (x: number) => Math.max(-1, Math.min(1, x))

export interface RecordOpts {
  seed: number
  ticks: number
  /** Bot difficulty 0..3. */
  difficulty?: number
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
      const cmd = gp.input.cmd
      const before = prev.get(p.id)
      prev.set(p.id, { yaw: cmd.yaw, pitch: cmd.pitch })
      if (!before) continue
      const dyaw = wrap(cmd.yaw - before.yaw)
      const dpitchUp = -(cmd.pitch - before.pitch) // protocol pitch is positive down
      const slot = gp.input.slot === 2 ? 1 : gp.input.slot === 3 ? 2 : 0
      const y = new Array<number>(OUTPUTS).fill(0)
      y[0] = clamp(cmd.forward)
      y[1] = clamp(cmd.side)
      y[2] = clamp(dyaw / MAX_TURN_DEG)
      y[3] = clamp(dpitchUp / MAX_TURN_DEG)
      y[4] = gp.input.fire ? 1 : 0
      y[5] = cmd.jump ? 1 : 0
      y[6] = cmd.duck ? 1 : 0
      y[7] = gp.input.reload ? 1 : 0
      y[8] = gp.input.scope ? 1 : 0
      y[9 + slot] = 1
      const x = features(observe(rayVisibility(world, view.players), view))
      if (x.length !== FEATURES) throw new Error('feature length drift')
      out.push({ x, y })
    }
  }
  return out
}
