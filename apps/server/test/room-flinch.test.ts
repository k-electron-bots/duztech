import { Room } from '@duztech/room'
import { describe, expect, it } from 'vitest'

type Snap = { id: number; punchPitch: number; punchYaw: number; punchRoll: number }

/**
 * Fire one shot from b at a point `rise` units above a's feet and report what the room
 * snapshot says. The aim height is a probe, not a pin: which heights land on which hit
 * group depends on the live pose (6fcd45f one-handed arm boxes), so the tests below search
 * the vertical line for the group they need and assert the group from the hit event.
 */
function shoot(rise: number, armor = 0) {
  const room = new Room('FLNCH', 1)
  const send = { send: () => {} } as never
  const aId = room.join('a', send) as number
  const bId = room.join('b', send) as number
  room.setTeam(aId, 'T')
  room.setTeam(bId, 'CT')
  room.tick()
  const g = room.game
  g.awaitingStart = false
  g.freezeUntilTick = 0
  const a = g.players.get(aId)
  const b = g.players.get(bId)
  if (!a || !b) throw new Error('no players')
  for (let i = 0; i < 80; i++) g.step() // past the 0.75 s deploy delay
  a.move.pos = [-1500, -500, -64]
  b.move.pos = [-1450, -500, -64]
  a.armor = armor
  a.helmet = false
  a.health = 1000
  const e = g.eyePos(b)
  const dx = a.move.pos[0] - e[0]
  const dy = a.move.pos[1] - e[1]
  const dz = a.move.pos[2] + rise - e[2]
  b.input = {
    ...b.input,
    fire: true,
    cmd: {
      ...b.input.cmd,
      yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
      pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
    },
  }
  const evs = g.step()
  const hit = evs.find((x) => x.t === 'hit' && x.target === aId)
  const snaps = (room as unknown as { snapPlayers(): Snap[] }).snapPlayers()
  return {
    group: hit && hit.t === 'hit' ? hit.group : null,
    sa: snaps.find((s) => s.id === aId),
    sb: snaps.find((s) => s.id === bId),
    shooterRecoil: b.guns[b.slot]?.punchPitch ?? Number.NaN,
  }
}

/** First aim height (feet+2 .. feet+70) whose hit lands on `group`, or fail loudly. */
function findRise(group: string) {
  for (let rise = 2; rise <= 70; rise += 2) {
    const r = shoot(rise)
    if (r.group === group) return { ...r, rise }
  }
  throw new Error(`no aim height on the victim lands on the ${group} hit group`)
}

// Sources [R] (reference dll 1f16a7f, player.cpp TraceAttack): chest, no kevlar: punchangle.x = -0.1 x dmg, clamp -4 (:757-760);
// stomach is the same rule (:773-776); arms assign no punch (:780-785). The 0.1 x dmg magnitude is [R]. The hit-group to
// height mapping is NOT pinned here (it is the live pose's business): the tests search for the group and assert it.
// Kevlar on: chest/stomach/arms set bShouldBleed false and assign no punch (m_iKevlar != ARMOR_NONE), covered below.
describe('snapshot carries the victim flinch only (issue #18)', () => {
  it('after a chest hit the victim snapshot has pitch punch, the shooter keeps only its recoil', () => {
    const r = findRise('chest')
    expect(r.group).toBe('chest')
    expect(r.sa?.punchPitch).toBeCloseTo(3.3, 9) // 0.1 x 33
    expect(r.sa?.punchRoll).toBe(0)
    // the shooter's own pitch is its weapon recoil, not the victim flinch
    expect(r.sb?.punchPitch).toBeCloseTo(r.shooterRecoil, 9)
    expect(r.sb?.punchPitch).not.toBeCloseTo(3.3, 3)
    expect(r.sb?.punchRoll).toBe(0)
  })

  it('an arms hit gives the victim no flinch (damage.ts victimFlinch: arms assign no punch)', () => {
    const r = findRise('arms')
    expect(r.group).toBe('arms')
    expect(r.sa?.punchPitch).toBe(0)
    expect(r.sa?.punchRoll).toBe(0)
  })

  it('a chest hit on a victim wearing kevlar gives no flinch ([R] player.cpp: kevlar skips the punch)', () => {
    const r = shoot(findRise('chest').rise, 100)
    expect(r.group).toBe('chest')
    expect(r.sa?.punchPitch).toBe(0)
  })
})
