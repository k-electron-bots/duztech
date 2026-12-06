/**
 * Replica-side adapter: translates room-protocol snapshots into the neutral WorldView of obs.ts.
 * Only translation lives here; what a player may know is decided in obs.ts.
 */
import type { NetEvent, PlayerSnap, ServerMsg } from '@duztech/protocol'
import type { SoundKind, ViewPlayer, ViewSound, WorldView } from './obs'

type Snap = Extract<ServerMsg, { t: 'snap' }>

/** Per-agent memory needed to turn state changes into the sound events the snapshot does not carry. */
export class AdapterState {
  private reloading = new Map<number, boolean>()
  private scoped = new Map<number, number>()
  liveSinceTick: number | null = null

  view(selfId: number, snap: Snap): WorldView {
    const sounds: ViewSound[] = []
    const weaponOf = new Map(snap.players.map((p) => [p.id, p.weapon]))
    for (const e of snap.events) {
      const s = soundOf(e, weaponOf)
      if (s) sounds.push(s)
    }
    // A reload start and a scope toggle are state changes in the snapshot, not events.
    for (const p of snap.players) {
      if (p.reloading && !this.reloading.get(p.id)) sounds.push({ kind: 'reload', sourceId: p.id })
      if (p.scoped !== (this.scoped.get(p.id) ?? 0)) sounds.push({ kind: 'zoom', sourceId: p.id })
      this.reloading.set(p.id, p.reloading)
      this.scoped.set(p.id, p.scoped)
    }
    const radar = snap.events.flatMap((e) => (e.t === 'radar' ? [e.id] : []))
    const frozen = snap.waiting || snap.tick < snap.freezeUntil
    if (frozen) this.liveSinceTick = null
    else if (this.liveSinceTick === null) this.liveSinceTick = snap.tick
    return {
      selfId,
      players: snap.players.map(viewPlayer),
      sounds,
      radar,
      round: {
        frozen,
        liveTicks: frozen || this.liveSinceTick === null ? 0 : snap.tick - this.liveSinceTick,
      },
    }
  }
}

function soundOf(e: NetEvent, weaponOf: Map<number, string>): ViewSound | null {
  const mk = (kind: SoundKind, sourceId: number, extra: Partial<ViewSound> = {}): ViewSound => ({
    kind,
    sourceId,
    ...extra,
  })
  switch (e.t) {
    case 'shot':
      return mk('shot', e.id, { weapon: weaponOf.get(e.id), silenced: e.silenced === true })
    case 'step':
      return mk('step', e.id)
    case 'dry':
      return mk('dry', e.id)
    case 'fall':
      return e.dmg >= 1 ? mk('land', e.id) : null // quiet group needs fall damage of at least 1
    default:
      return null
  }
}

/** Snapshot pitch is positive looking down; the contract is positive looking up. */
function viewPlayer(p: PlayerSnap): ViewPlayer {
  return {
    id: p.id,
    team: p.team,
    alive: p.alive,
    pos: p.pos,
    vel: p.vel,
    yaw: p.yaw,
    pitch: -p.pitch,
    ducked: p.ducked,
    health: p.health,
    armor: p.armor,
    weapon: p.weapon,
    ammo: p.ammo,
    reserve: p.reserve,
    reloading: p.reloading,
    onGround: p.onGround,
  }
}
