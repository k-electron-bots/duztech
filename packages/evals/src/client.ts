/**
 * Headless real-protocol client: joins a room over the real WebSocket as a human slot, observes through the shared
 * contract, and sends the same Cmd a human client sends. No render, no buy action (none exists in the protocol).
 */
import type { Cmd, ClientMsg, ServerMsg } from '@duztech/protocol'
import WebSocket from 'ws'
import { AdapterState } from './duztech-adapter'
import { type Observation, type Terrain, observe, rayVisibility } from './obs'
import type { RayWorld } from '@duztech/sim'

type Snap = Extract<ServerMsg, { t: 'snap' }>

/** What a policy emits per decision step. Angles are deltas in degrees; pitch positive looks up. */
export interface Action {
  forward: number
  side: number
  jump: boolean
  duck: boolean
  walk: boolean
  dyaw: number
  dpitch: number
  fire: boolean
  reload: boolean
  scope: boolean
  /** Protocol slot: 0 no change, 1 primary, 2 pistol, 3 knife. */
  slot: 0 | 1 | 2 | 3
}
export type Policy = (obs: Observation, step: number) => Action

/**
 * The server sends a snapshot every 5th tick (20 Hz), so an agent can decide at most once per snapshot. The judge
 * approved 25 Hz; the observation cadence caps it at 20 Hz, so we decide on every snapshot and send 5 cmds (one per
 * tick) per message. The reference side must use the same 20 Hz cadence.
 */
export const DECISION_EVERY_TICKS = 5
export const CMDS_PER_MESSAGE = 5

export interface AgentOpts {
  url: string
  name: string
  team: 'T' | 'CT'
  policy: Policy
  world: RayWorld
  terrain: Terrain
  /** Join this room, or create one when omitted. */
  code?: string
  /** Called with every observation the agent builds (loggers use it to note first contact). */
  onObs?: (obs: Observation, tick: number) => void
  /** Called with every snapshot the agent receives (loggers feed on all seats). */
  onSnap?: (s: Snap) => void
}

export class AgentClient {
  id = -1
  code = ''
  lastSnap: Snap | null = null
  roundsSeen = 0
  errors: string[] = []
  snaps = 0
  /** Lockstep sync: snapshot tick of the last decision, and the newest ping tick the server has echoed. */
  lastDecisionSnapTick = -1
  ackedPong = -1
  private ws!: WebSocket
  private seq = 0
  private yaw = 0
  private pitch = 0 // protocol convention: positive looks down
  private step = 0
  private nextDecision = 0
  private adapter: AdapterState
  private lastWinner: string | null = null
  private ready!: () => void
  readonly welcomed = new Promise<void>((r) => {
    this.ready = r
  })

  constructor(private o: AgentOpts) {
    this.adapter = new AdapterState(o.terrain)
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.o.url)
      this.ws.on('error', reject)
      this.ws.on('message', (d) => this.onMsg(JSON.parse(d.toString()) as ServerMsg))
      this.ws.on('open', () => {
        this.send(
          this.o.code
            ? { t: 'join', code: this.o.code, name: this.o.name }
            : { t: 'create', name: this.o.name },
        )
        resolve()
      })
    })
  }

  close(): void {
    this.ws.close()
  }

  send(m: ClientMsg): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m))
  }

  private onMsg(m: ServerMsg): void {
    switch (m.t) {
      case 'welcome':
        this.id = m.id
        this.code = m.code
        this.send({ t: 'team', team: this.o.team })
        this.ready()
        return
      case 'pong':
        this.ackedPong = Math.max(this.ackedPong, m.c)
        return
      case 'sping':
        this.send({ t: 'spong', n: m.n })
        return
      case 'error':
        this.errors.push(m.message)
        return
      case 'snap':
        this.onSnap(m)
        return
      default:
    }
  }

  private onSnap(s: Snap): void {
    this.snaps++
    this.o.onSnap?.(s)
    this.lastSnap = s
    if (s.roundWinner && s.roundWinner !== this.lastWinner) this.roundsSeen++
    this.lastWinner = s.roundWinner
    const me = s.players.find((p) => p.id === this.id)
    // Always advance the adapter so state-change sounds are not missed between decisions.
    const view = this.adapter.view(this.id, s)
    if (!me || s.waiting || s.tick < this.nextDecision) return
    this.nextDecision = s.tick + DECISION_EVERY_TICKS
    // The visibility closure reads players by id from the view it was built with, so build it per decision.
    const obs = observe(rayVisibility(this.o.world, view.players), view)
    this.o.onObs?.(obs, s.tick)
    if (!me.alive) {
      this.sendCmds(emptyAction(), s.tick)
      return
    }
    if (this.step === 0) {
      this.yaw = me.yaw
      this.pitch = me.pitch
    }
    this.sendCmds(this.o.policy(obs, this.step++), s.tick)
  }

  /** True when this agent has the snapshot for `tick` (or later) and, if it decided on it, the server has its cmds. */
  settled(tick: number): boolean {
    const s = this.lastSnap
    if (!s || s.tick < tick) return false
    return this.lastDecisionSnapTick !== s.tick || this.ackedPong >= s.tick
  }

  private sendCmds(a: Action, viewTick: number): void {
    this.lastDecisionSnapTick = viewTick
    this.yaw += a.dyaw
    this.pitch = Math.max(-89, Math.min(89, this.pitch - a.dpitch))
    const cmds: Cmd[] = []
    for (let i = 0; i < CMDS_PER_MESSAGE; i++)
      cmds.push({
        seq: this.seq++,
        forward: a.forward,
        side: a.side,
        jump: a.jump,
        duck: a.duck,
        walk: a.walk,
        yaw: this.yaw,
        pitch: this.pitch,
        fire: a.fire,
        reload: a.reload && i === 0,
        scope: a.scope,
        slot: a.slot,
        viewTick,
      })
    this.send({ t: 'input', cmds })
    // Sockets are ordered, so the echo proves the server has read the cmds above (lockstep uses it to sync).
    this.send({ t: 'ping', c: viewTick })
  }
}

export function emptyAction(): Action {
  return {
    forward: 0,
    side: 0,
    jump: false,
    duck: false,
    walk: false,
    dyaw: 0,
    dpitch: 0,
    fire: false,
    reload: false,
    scope: false,
    slot: 0,
  }
}
