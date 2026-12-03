import { Room } from '@duztech/room'
import { describe, expect, it } from 'vitest'

type Snap = { id: number; punchPitch: number; punchYaw: number; punchRoll: number }

describe('snapshot carries the victim flinch only (issue #18)', () => {
  it('after a chest hit the victim snapshot has pitch punch, the shooter keeps only its recoil', () => {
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
    a.armor = 0
    a.helmet = false
    a.health = 1000
    const e = g.eyePos(b)
    const dx = a.move.pos[0] - e[0]
    const dy = a.move.pos[1] - e[1]
    const dz = a.move.pos[2] + 50 - e[2]
    b.input = {
      ...b.input,
      fire: true,
      cmd: {
        ...b.input.cmd,
        yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
        pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
      },
    }
    g.step()
    const snaps = (room as unknown as { snapPlayers(): Snap[] }).snapPlayers()
    const sa = snaps.find((s) => s.id === aId)
    const sb = snaps.find((s) => s.id === bId)
    expect(sa?.punchPitch).toBeCloseTo(3.3, 9) // 0.1 x 33
    expect(sa?.punchRoll).toBe(0)
    // the shooter's own pitch is its weapon recoil, not the victim flinch
    expect(sb?.punchPitch).toBeCloseTo(b.guns[b.slot]?.punchPitch ?? Number.NaN, 9)
    expect(sb?.punchPitch).not.toBeCloseTo(3.3, 3)
    expect(sb?.punchRoll).toBe(0)
  })
})
