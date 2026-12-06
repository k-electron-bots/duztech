import { describe, expect, it } from 'vitest'
import { Room } from '../src/room'

// Row 1.174(a), judge ruling 2026-12-06: the reference quota maintenance adds or kicks at most ONE bot per call
// (cs_bot_manager.cpp:1017-1075: BotAddCommand then the call ends; a kick returns). The replica filled every missing
// bot in one call. Per-call structure only: no interval is claimed, one bot per Room tick is the replica's call rate.
const mk = () => new Room('BCDFG', 7, () => 0)
const total = (r: Room) => [...r.game.players.values()].filter((p) => p.bot).length

describe('bot quota trickles in, one per tick [R structure]', () => {
  it('adds at most one bot per tick until the quota is met', () => {
    const r = mk()
    r.setTeamMax(3) // T: 2 bots + 1 human, CT: 3 bots
    const h = r.join('h', { send() {} }) as number
    r.setTeam(h, 'T')
    const seen: number[] = []
    for (let i = 0; i < 8; i++) {
      r.tick()
      seen.push(total(r))
    }
    expect(seen.slice(0, 5)).toEqual([1, 2, 3, 4, 5])
    expect(seen[7]).toBe(5)
  })

  it('kicks at most one surplus bot per tick', () => {
    const r = mk()
    r.setTeamMax(3) // T: 2 bots + 1 human, CT: 3 bots
    const h = r.join('h', { send() {} }) as number
    r.setTeam(h, 'T')
    for (let i = 0; i < 10; i++) r.tick()
    expect(total(r)).toBe(5)
    r.setFillBots(false)
    const seen: number[] = []
    for (let i = 0; i < 3; i++) {
      r.tick()
      seen.push(total(r))
    }
    expect(seen).toEqual([4, 3, 2])
  })
})
