import type { Game, Player } from './game'
import type { Rng } from './rng'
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
}
const mem = new WeakMap<Player, BotMem>()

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
  let goal: Vec3 | null = best ? best.move.pos : null
  if (!p.guns[1]) {
    let pd = 1400
    game.map.pickups.forEach((pk, i) => {
      if (!game.pickupAvailable(i)) return
      const d = Math.hypot(pk.pos[0] - p.move.pos[0], pk.pos[1] - p.move.pos[1])
      if (d < pd) {
        pd = d
        goal = pk.pos
      }
    })
  }
  if (!goal) goal = [-1700, -300, 0]

  const gx = goal[0] - p.move.pos[0]
  const gy = goal[1] - p.move.pos[1]
  const goalYaw = (Math.atan2(gy, gx) * 180) / Math.PI
  let aimYaw = goalYaw
  let aimPitch = 0
  if (best && bestSeen) {
    const dx = best.move.pos[0] - eye[0]
    const dy = best.move.pos[1] - eye[1]
    const dz = best.move.pos[2] + (best.move.ducked ? 28 : 56) - eye[2]
    aimYaw = (Math.atan2(dy, dx) * 180) / Math.PI
    aimPitch = (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI
  }
  if (game.tick >= m.noiseUntil) {
    m.yawErrNoise = rng.range(-1, 1) * (1 - skill) * 6
    m.noiseUntil = game.tick + 20
  }
  const turn = 2 + skill * 6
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
  let forward = 1
  if (engaging && bestD < 500) forward = bestD < 250 ? -0.5 : 0
  const unstick = game.tick < m.unstickUntil
  const slot = p.slot
  m.fireToggle = !m.fireToggle
  p.input = {
    cmd: {
      forward: unstick ? 1 : forward,
      side: engaging || unstick ? m.strafeDir : 0,
      jump: unstick && game.tick % 20 === 0,
      duck: false,
      walk: engaging && bestD > 700 && skill > 0.4,
      yaw,
      pitch,
    },
    fire:
      engaging &&
      yawErr < 4 + (1 - skill) * 6 &&
      (p.guns[slot]?.weaponId === 'knife' ? bestD < 60 : true) &&
      m.fireToggle,
    reload: (p.guns[slot]?.ammo ?? 1) === 0,
    scope: false,
    slot: p.guns[1] && p.slot !== 1 ? 1 : 0,
    viewTick: game.tick,
  }
}
