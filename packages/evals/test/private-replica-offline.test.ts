import { expect, it, vi } from 'vitest'
import { createPrivateReplica } from '../src/pilot/private-replica'
import { openSource, verifyApplied } from '../src/pilot/receipt-stream'

vi.mock('@duztech/sim', async (original) => {
  const sim = await original<typeof import('@duztech/sim')>()
  class FakeGame {
    tick = 0
    awaitingStart = false
    phase = 'freeze'
    players = new Map()
    addPlayer(id: number, name: string, team: string) {
      this.players.set(id, { id, name, team, bot: false })
    }
    teamCounts() {
      return {
        T: [...this.players.values()].filter((p) => p.team === 'T').length,
        CT: [...this.players.values()].filter((p) => p.team === 'CT').length,
      }
    }
    step() {
      return ++this.tick === 3 ? [{ t: 'roundEnd', winner: 'CT' }] : []
    }
  }
  return { ...sim, Game: FakeGame, loadArena: () => ({}), botHear: () => {} }
})

it('uses a closed private Room with a fake engine and binds raw admission and applied rows', () => {
  const identity = {
    attempt: 'offline',
    side: 'replica',
    build: 'fake',
    producer: 'fake-room',
  } as const
  const driver = createPrivateReplica(identity, 1, 5, 1)
  expect(Object.keys(driver).sort()).toEqual(['admit', 'evidence', 'start', 'step'])
  driver.start()
  const packet = Buffer.from(
    JSON.stringify({
      t: 'input',
      cmds: Array.from({ length: 5 }, (_, i) => ({
        seq: i + 1,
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
        viewTick: 1,
      })),
    }),
  )
  driver.admit(Array.from({ length: 12 }, () => packet))
  driver.step()
  driver.step()
  expect(() => driver.step()).toThrow('private replica sealed')
  const result = driver.evidence()
  const source = openSource(result.capture, identity)
  expect(source.end).toEqual({ reason: 'first-round-end', tick: 3 })
  expect(result.applied).toHaveLength(24)
  for (const pair of result.applied) verifyApplied(source, pair.admission, pair.consumption)
  expect(result.queuedTail.every(({ sequences }) => sequences.join(',') === '3,4,5')).toBe(true)
})
