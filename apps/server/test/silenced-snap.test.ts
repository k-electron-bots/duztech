import { Room } from '@duztech/room'
import { newGun } from '@duztech/sim'
import type { Cmd, ServerMsg } from '@duztech/protocol'
import { describe, expect, it } from 'vitest'

const cmd = (seq: number, over: Partial<Cmd> = {}): Cmd => ({
  seq,
  forward: 0,
  side: 0,
  jump: false,
  duck: false,
  walk: false,
  yaw: 0,
  pitch: 0,
  fire: false,
  reload: false,
  scope: false,
  slot: 0,
  viewTick: 0,
  ...over,
})

function setup() {
  const room = new Room('TESTZ', 3)
  const msgs: ServerMsg[] = []
  const id = room.join('a', { send: (m: ServerMsg) => msgs.push(m) } as never) as number
  room.setTeam(id, 'CT') // CT spawns with the USP
  room.setTeamMax(1) // the fill gives T one bot; the human's side gets none
  room.tick()
  room.game.freezeUntilTick = 0
  for (let t = 0; t < 90; t++) room.tick() // past the 0.75 s deploy delay (issue #39)
  const mine = () => {
    const snaps = msgs.filter((m): m is Extract<ServerMsg, { t: 'snap' }> => m.t === 'snap')
    return snaps[snaps.length - 1]?.players.find((p) => p.id === id)
  }
  let seq = 0
  // one command, then a release so the next press is a fresh rising edge, then let snapshots flow
  const press = (over: Partial<Cmd>) => {
    room.pushInput(id, [cmd(++seq, over), cmd(++seq)])
    for (let t = 0; t < 12; t++) room.tick()
  }
  const wait = () => {
    for (let t = 0; t < 400; t++) room.tick() // clear the 2-3 s toggle block
  }
  return { room, id, mine, press, wait }
}

describe('snapshot carries the silencer state for the first-person viewmodel (#16)', () => {
  it('USP: silenced flips on the secondary attack and flips back', () => {
    const { mine, press, wait } = setup()
    expect(mine()?.weapon).toBe('usp')
    expect(mine()?.silenced).toBe(false)
    press({ scope: true })
    expect(mine()?.silenced).toBe(true)
    wait()
    press({ scope: true })
    expect(mine()?.silenced).toBe(false)
  })

  it('M4A1: silenced flips on the secondary attack and flips back', () => {
    const { room, id, mine, press, wait } = setup()
    const p = room.game.players.get(id)
    if (!p) throw new Error('no player')
    p.guns[1] = newGun('m4a1')
    press({ slot: 1 })
    expect(mine()?.weapon).toBe('m4a1')
    expect(mine()?.silenced).toBe(false)
    wait() // deploy time after the switch
    press({ scope: true })
    expect(mine()?.silenced).toBe(true)
    wait()
    press({ scope: true })
    expect(mine()?.silenced).toBe(false)
  })

  it('switching away from a silenced gun drops the flag; switching back restores it', () => {
    const { mine, press, wait } = setup()
    press({ scope: true })
    expect(mine()?.silenced).toBe(true)
    wait()
    press({ slot: 3 })
    expect(mine()?.weapon).toBe('knife')
    expect(mine()?.silenced).toBe(false)
    press({ slot: 2 })
    expect(mine()?.weapon).toBe('usp')
    expect(mine()?.silenced).toBe(true)
  })
})
