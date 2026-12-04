import type { Game, Player } from './game'
import type { UserCmd } from './movement'
import type { Rng } from './rng'
import { DT, TICK_RATE } from './constants'
import { type RoamMem, newRoam, roamStep } from './botroam'
import { clearClue, freshestClue, senseOf } from './botsense'
import { type NavNode, navFor } from './nav'
import type { Vec3 } from './vec'

interface BotMem {
  strafeDir: number
  strafeUntil: number
  stuckTicks: number
  lastPos: Vec3
  unstickUntil: number
  fireToggle: boolean
  yawErrNoise: number
  noiseUntil: number
  seenSince: number // tick the current target came into view, -1 when none
  roam: RoamMem
}
const mem = new WeakMap<Player, BotMem>()

/** The enemy a bot may aim at or walk to: only one it can see right now. A hidden enemy gives null (no tracking through walls). */
export function visibleEnemy(best: Player | null, seen: boolean): Player | null {
  return best && seen ? best : null
}

const wrap = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180

/** Simple deterministic bot brain: sets p.input each tick. Skill 0..1 scales aim error and turn speed. */
export function botThink(game: Game, p: Player, rng: Rng, skill = 0.5): void {
  if (!p.alive) return
  let m = mem.get(p)
  if (!m) {
    m = {
      strafeDir: 1,
      strafeUntil: 0,
      stuckTicks: 0,
      lastPos: [...p.move.pos] as Vec3,
      unstickUntil: 0,
      fireToggle: false,
      yawErrNoise: 0,
      noiseUntil: 0,
      seenSince: -1,
      roam: newRoam(game.map),
    }
    mem.set(p, m)
  }
  const eye = game.eyePos(p)
  let best: Player | null = null
  let bestD = Number.POSITIVE_INFINITY
  let bestSeen = false
  for (const o of game.players.values()) {
    if (!o.alive || o.team === p.team) continue
    const dx = o.move.pos[0] - eye[0]
    const dy = o.move.pos[1] - eye[1]
    const dz = o.move.pos[2] + 48 - eye[2]
    const d = Math.hypot(dx, dy, dz)
    const seen = game.map.world.raycast(eye, [dx / d, dy / d, dz / d], d) >= d - 1
    if ((seen && !bestSeen) || (seen === bestSeen && d < bestD)) {
      best = o
      bestD = d
      bestSeen = seen
    }
  }

  // Goal: a free primary pickup if unarmed and one is near, else the enemy.
  // A bot only knows about an enemy it can see: no tracking through walls.
  const target = visibleEnemy(best, bestSeen)
  let goal: Vec3 | null = target ? target.move.pos : null
  let pickupGoal: Vec3 | null = null
  if (!p.guns[1]) {
    let pd = 1400
    game.map.pickups.forEach((pk, i) => {
      if (!game.pickupAvailable(i)) return
      const d = Math.hypot(pk.pos[0] - p.move.pos[0], pk.pos[1] - p.move.pos[1])
      if (d < pd) {
        pd = d
        goal = pk.pos
        pickupGoal = pk.pos
      }
    })
  }

  const gx = goal ? goal[0] - p.move.pos[0] : 0
  const gy = goal ? goal[1] - p.move.pos[1] : 0
  const goalYaw = goal ? (Math.atan2(gy, gx) * 180) / Math.PI : p.input.cmd.yaw
  let aimYaw = goalYaw
  let aimPitch = 0
  if (target) {
    const dx = target.move.pos[0] - eye[0]
    const dy = target.move.pos[1] - eye[1]
    const dz = target.move.pos[2] + (target.move.ducked ? 28 : 56) - eye[2]
    aimYaw = (Math.atan2(dy, dx) * 180) / Math.PI
    aimPitch = (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI
  }
  if (game.tick >= m.noiseUntil) {
    m.yawErrNoise = rng.range(-1, 1) * (1.4 - skill) * 5
    m.noiseUntil = game.tick + Math.round(0.25 * TICK_RATE)
  }
  const turn = (50 + skill * 140) * DT // degrees per tick: about 90 to 190 deg/s
  const cur = p.input.cmd
  const yaw = cur.yaw + Math.max(-turn, Math.min(turn, wrap(aimYaw + m.yawErrNoise - cur.yaw)))
  const pitch = cur.pitch + Math.max(-turn, Math.min(turn, aimPitch - cur.pitch))
  const yawErr = Math.abs(wrap(aimYaw - yaw))

  // Stuck detection.
  const moved = Math.hypot(p.move.pos[0] - m.lastPos[0], p.move.pos[1] - m.lastPos[1])
  if (game.tick % 15 === 0) {
    m.stuckTicks = moved < 20 ? m.stuckTicks + 15 : 0
    m.lastPos = [...p.move.pos] as Vec3
  }
  if (m.stuckTicks >= 45) {
    m.unstickUntil = game.tick + 40
    m.strafeDir = rng.next() < 0.5 ? -1 : 1
    m.stuckTicks = 0
  }
  if (game.tick >= m.strafeUntil) {
    m.strafeDir = rng.next() < 0.5 ? -1 : 1
    m.strafeUntil = game.tick + 20 + Math.floor(rng.next() * 40)
  }

  const engaging = best !== null && bestSeen
  if (best && bestSeen) senseOf(p).seen = { pos: [...best.move.pos] as Vec3, tick: game.tick }
  if (!engaging) m.seenSince = -1
  else if (m.seenSince < 0) m.seenSince = game.tick
  // reaction time before the first shot, then bursts of 0.3 s with 0.5 s pauses
  const reacted =
    m.seenSince >= 0 && game.tick - m.seenSince > Math.round((0.45 - skill * 0.2) * TICK_RATE)
  const burst =
    (game.tick - m.seenSince) % Math.round(0.8 * TICK_RATE) < Math.round(0.3 * TICK_RATE)
  let forward = 1
  if (engaging && bestD < 500) forward = bestD < 250 ? -0.5 : 0
  const unstick = game.tick < m.unstickUntil
  // No enemy in sight: an unarmed bot with a free pickup in reach routes to it over the nav graph, otherwise it roams.
  let roamCmd: UserCmd | null = null
  if (!engaging || bestD > 500) {
    let node = -1
    const nav = navFor(game.map)
    if (pickupGoal) node = nav.nearest(pickupGoal, 96)
    // Seen but far: close in along the nav graph (a straight line runs into walls and the water channel).
    if (node < 0 && engaging && best) node = nav.nearest(best.move.pos, 160)
    // Hunt: go to where an enemy was last seen or heard (the freshest clue). The fix is
    // approximate, so once at the closest walkable spot, search a few nearby spots before
    // giving up and roaming on. Arrival is measured against the clue's node, not the raw
    // estimate: standing near a node that is still far from the estimate is arrival, not a stall.
    const clue = node < 0 ? freshestClue(p, game.tick) : null
    if (clue) {
      const clueNode = nav.nearest(clue.pos, 160)
      const cn = clueNode >= 0 ? (nav.nodes[clueNode] as NavNode).pos : null
      const at =
        !cn ||
        (Math.hypot(cn[0] - p.move.pos[0], cn[1] - p.move.pos[1]) < 96 &&
          Math.abs(cn[2] - p.move.pos[2]) < 48)
      if (!at && cn) node = clueNode
      else if (senseOf(p).searchLeft <= 0) clearClue(p, clue)
      else {
        const spots = nav.nodes.filter(
          (n) =>
            Math.hypot(n.pos[0] - clue.pos[0], n.pos[1] - clue.pos[1]) < 400 &&
            Math.abs(n.pos[2] - clue.pos[2]) < 100,
        )
        if (spots.length === 0) clearClue(p, clue)
        else {
          senseOf(p).searchLeft--
          node = spots[Math.floor(rng.next() * spots.length)]?.id ?? -1
        }
      }
    }
    roamCmd = roamStep(game.map, p.move, m.roam, game.tick, rng, node)
  }
  const slot = p.slot
  m.fireToggle = !m.fireToggle
  let cmd: UserCmd = roamCmd ?? {
    forward: unstick ? 1 : forward,
    side: engaging || unstick ? m.strafeDir : 0,
    jump: unstick && game.tick % 20 === 0,
    duck: false,
    walk: engaging && bestD > 700 && skill > 0.4,
    yaw,
    pitch,
  }
  // Movement outside the nav follower (combat strafing, off-graph fallback) has no edge context:
  // brake before momentum carries the bot off a floor, the same guard the follower uses.
  if (!roamCmd && p.move.onGround) {
    const sp = Math.hypot(p.move.vel[0], p.move.vel[1])
    if (sp > 40) {
      const L = Math.min(34, Math.max(10, sp * 0.16))
      const px = p.move.pos[0] + (p.move.vel[0] / sp) * L
      const py = p.move.pos[1] + (p.move.vel[1] / sp) * L
      if (!m.roam.probe(px, py, p.move.pos[2]))
        cmd = {
          ...cmd,
          yaw: (Math.atan2(p.move.vel[1], p.move.vel[0]) * 180) / Math.PI,
          forward: -1,
          side: 0,
          jump: false,
        }
    }
  }
  p.input = {
    cmd,
    fire:
      engaging &&
      reacted &&
      burst &&
      yawErr < 4 + (1 - skill) * 6 &&
      (p.guns[slot]?.weaponId === 'knife' ? bestD < 60 : true) &&
      m.fireToggle,
    reload: (p.guns[slot]?.ammo ?? 1) === 0,
    scope: false,
    slot: p.guns[1] && p.slot !== 1 ? 1 : 0,
    viewTick: game.tick,
  }
}
