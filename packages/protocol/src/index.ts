import { z } from 'zod'

const num = z.number().finite()
export const Vec3 = z.tuple([num, num, num])

export const CmdSchema = z.object({
  seq: z.number().int().nonnegative(),
  forward: z.number().min(-1).max(1),
  side: z.number().min(-1).max(1),
  up: z.number().min(-1).max(1).optional(), // swim up/down (+moveup / +movedown); omitted by older clients
  jump: z.boolean(),
  duck: z.boolean(),
  walk: z.boolean(),
  yaw: num,
  pitch: num.min(-89).max(89),
  seed: z.number().int().min(0).max(255).optional(),
  fire: z.boolean(),
  // Press edges since the previous cmd (0 when omitted by an older client): lets a release + re-press between ticks reach the sim.
  firePresses: z.number().int().min(0).max(255).optional(),
  reload: z.boolean(),
  scope: z.boolean(),
  flashlight: z.boolean().optional(), // impulse 100 (row 1.129); omitted by older clients
  drop: z.boolean().optional(), // drop the active weapon (row 1.120); omitted by older clients
  suicide: z.boolean().optional(), // console `kill` (row 1.163); debug hook only on the client, omitted by older clients
  slot: z.number().int().min(0).max(3),
  lastinv: z.boolean().optional(), // `lastinv` command (rows 1.178-1.182); omitted by older clients
  autoSwitch: z.number().int().min(0).max(1).optional(), // _cl_autowepswitch; omitted = 1 (stock default)
  viewTick: z.number().int().nonnegative(),
})
export type Cmd = z.infer<typeof CmdSchema>

export const ROOM_CODE_LEN = 5
export const ROOM_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ'
export const RoomCode = z
  .string()
  .length(ROOM_CODE_LEN)
  .regex(/^[A-Z]+$/)
export const PlayerName = z.string().trim().min(1).max(16)

export const ClientMsg = z.discriminatedUnion('t', [
  z.object({ t: z.literal('create'), name: PlayerName }),
  z.object({ t: z.literal('join'), code: RoomCode, name: PlayerName }),
  z.object({ t: z.literal('input'), cmds: z.array(CmdSchema).min(1).max(10) }),
  /** Host only (spec 007): one team max size 1..6 for both teams, whether empty slots fill with bots, and an optional difficulty 0..3 (EASY..EXPERT). */
  z.object({
    t: z.literal('bots'),
    max: z.number().int().min(1).max(6),
    fill: z.boolean(),
    difficulty: z.number().int().min(0).max(3).optional(),
    /** mp_autoteambalance; the room only applies it while it has bots. */
    autobalance: z.boolean().optional(),
  }),
  z.object({ t: z.literal('team'), team: z.enum(['T', 'CT']) }),
  z.object({ t: z.literal('ping'), c: num }),
  /** Reply to a server 'sping': lets the server measure RTT itself (#52). */
  z.object({ t: z.literal('spong'), n: z.number().int().nonnegative() }),
])
export type ClientMsg = z.infer<typeof ClientMsg>

/** A dropped weapon on the ground (issue #44). */
export interface WeaponBoxSnap {
  id: number
  weapon: string
  pos: [number, number, number]
  resting: boolean
}

export interface PlayerSnap {
  id: number
  name: string
  team: 'T' | 'CT'
  bot: boolean
  pos: [number, number, number]
  vel: [number, number, number]
  yaw: number
  pitch: number
  ducked: boolean
  /** Replay-restart movement state (E21/E22): the client's reconciliation replay must resume from
   * the server's exact transition state at the acked cmd, not from the predictor's current values.
   * ducking/duckTime/duckRise: mid ground-duck transition (flDuckTime/bInDuck); onGround and
   * jumpHeld: airborne + oldbuttons state at the acked cmd; jumpSlow: post-jump slowdown timer in
   * ms (scales jump height and ground speed while it runs). */
  ducking: boolean
  duckTime: number
  duckRise: boolean
  onGround: boolean
  jumpHeld: boolean
  jumpSlow: number
  alive: boolean
  /** Appearance slot 1..4 (random variant assigned at creation; the Choose Appearance menu is retired). */
  appearance?: number
  health: number
  armor: number
  weapon: string
  /** Held weapon ids by slot: [primary, pistol, knife], null when empty (weapon selection HUD). */
  inv?: (string | null)[]
  ammo: number
  reserve: number
  reloading: boolean
  scoped: number
  /** Current shot-cone half-width (sim currentSpread: air / moving / ducked / standing x shot accuracy). 0 for the knife. Drives the crosshair gap (#53). */
  spread: number
  /** Silencer fitted on the held gun (GunState.silenced). Read-only copy for the first-person viewmodel. */
  silenced: boolean
  /** Burst mode on the held gun (GunState.burstMode); the client predicts the follow-up rounds locally. */
  burst: boolean
  /** Sim view punch in degrees, positive pitch = kicked up (GunState.punchPitch/punchYaw). */
  punchPitch: number
  punchYaw: number
  /** Landing view punch as camera roll, degrees (GunState.punchRoll). */
  punchRoll: number
  kills: number
  deaths: number
}

export type NetEvent =
  | {
      t: 'shot'
      id: number
      from: [number, number, number]
      ends: [number, number, number][]
      /** World-impact points (ray stops in the world) with the ray direction, for impact decals. */
      worldHits?: { at: [number, number, number]; dir: [number, number, number] }[]
      silenced?: boolean
    }
  | {
      t: 'hit'
      id: number
      target: number
      group: string
      dmg: number
      killed: boolean
      /** Attacker origin (feet), the direction origin for the victim's pain compass (row 1.41).
       *  Victim-addressed like the reference damage message: stripped for every other seat. */
      from?: [number, number, number]
      /** Occurrence tick: the sim step that produced this hit (row 1.41). A snap batches up to
       *  SNAP_EVERY steps, so the snap tick is NOT the occurrence tick; the victim's pain
       *  compass groups by this field (source: one Damage message per frame, last inflictor's
       *  Center). Optional: old servers omit it and clients must not collapse without it. */
      et?: number
    }
  | { t: 'kill'; killer: number; victim: number; weapon: string; headshot: boolean }
  /** A knife attack, hit or miss (wpn_knife.cpp:113 per-swing event): swing/stab, what the trace
   *  stopped on, and the attacker's eye position for positional sound. */
  | {
      t: 'melee'
      id: number
      stab: boolean
      hit: 'none' | 'world' | 'player'
      from: [number, number, number]
    }
  | { t: 'fall'; id: number; dmg: number; velocity: number; killed: boolean }
  | { t: 'drown'; id: number; dmg: number; killed: boolean }
  | { t: 'step'; id: number; volume: number; surface: string }
  | { t: 'spawn'; id: number }
  /** Teammate radar origin (row 1.92). Delivered only to living seats on `team`; never to the enemy team. */
  | { t: 'radar'; id: number; team: 'T' | 'CT'; pos: [number, number, number] }
  | { t: 'pickup'; id: number; weapon: string }
  | { t: 'drop'; id: number; weapon: string }
  | { t: 'dry'; id: number }
  | { t: 'roundEnd'; winner: 'T' | 'CT' | 'draw' }

export type ServerMsg =
  | { t: 'welcome'; id: number; code: string; host: boolean; tickRate: number }
  | {
      t: 'snap'
      tick: number
      ack: number
      players: PlayerSnap[]
      pickups: boolean[]
      boxes: WeaponBoxSnap[]
      score: { T: number; CT: number }
      events: NetEvent[]
      /** Set from the round decision until the restart (the dwell); null while a round is on. */
      roundWinner: 'T' | 'CT' | 'draw' | null
      freezeUntil: number
      waiting: boolean
    }
  | { t: 'error'; message: string }
  | { t: 'pong'; c: number }
  /** Server-initiated latency probe; the client echoes n as 'spong'. */
  | { t: 'sping'; n: number }
  | { t: 'room'; code: string; humans: number; bots: number }

export function parseClientMsg(raw: string): ClientMsg | null {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return null
  }
  const r = ClientMsg.safeParse(json)
  return r.success ? r.data : null
}
