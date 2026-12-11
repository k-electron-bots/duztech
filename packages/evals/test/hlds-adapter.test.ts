import { describe, expect, it } from 'vitest'
import { emptyAction } from '../src/client'
import {
  commandBatch,
  HldsSeat,
  type NativeSnapshot,
  observeNative,
  parseNativeHeader,
  parsePlayer,
  parseView,
} from '../src/hlds-adapter'

const player = (id: number, x: number, y = 0) =>
  parsePlayer(`P ${id} ${id} 1 ${x} ${y} 0 0 0 0 0 0 0 100 0 17 20 40 0 1 0 0 0 0 0 0 0`, id)
const snapshot = (): NativeSnapshot => ({
  tick: 10,
  frozen: false,
  liveTicks: 5,
  winner: 0,
  players: [player(1, 0), player(2, 100)],
  view: [
    [0, 0],
    [0, 0],
  ],
  events: [],
})

describe('native bridge adapter', () => {
  it('accepts protocol 2 / OBS 4 and rejects stale or mismatched headers', () => {
    expect(parseNativeHeader('H 2 4 2', 2)).toEqual({ protocol: 2, obsVersion: 4 })
    for (const bad of ['H 2 3 2', 'H 3 4 2', 'H 2 4 12', 'H 2 4 2 extra']) {
      expect(() => parseNativeHeader(bad, 2)).toThrow('native wire pin mismatch')
    }
  })
  it('never feeds a hidden enemy to a policy, even when its raw identity/state changes', () => {
    const s = snapshot()
    const a = observeNative(s, 1)
    s.players[1].pos = [200, 17, 10]
    s.players[1].health = 33
    expect(observeNative(s, 1)).toEqual(a)
    s.view[0][1] = 7
    expect(observeNative(s, 1).enemies).toHaveLength(1)
  })
  it('latches a five-command two-seat batch with reload on command zero only', () => {
    const s = snapshot()
    const a = { ...emptyAction(), reload: true, fire: true, dpitch: 6, dyaw: -4 }
    const seats = [new HldsSeat(() => a), new HldsSeat(() => emptyAction())]
    const batch = commandBatch(
      10,
      seats,
      seats.map((seat, i) => seat.decide(observeNative(s, i + 1))),
    )
    const lines = batch.trimEnd().split('\n')
    expect(lines).toHaveLength(11)
    expect(lines[0]).toBe('A 10 2')
    for (let i = 0; i < 5; i++) {
      expect(lines[i * 2 + 1]).toBe(`C ${i} 1 0 0 -6 356 ${i === 0 ? 8193 : 1} 0 0`)
      expect(lines[i * 2 + 2]).toBe(`C ${i} 2 0 0 0 0 0 0 0`)
    }
  })
  it('rejects out-of-contract mask and numeric input', () => {
    expect(() => parseView('V 1 0 32', 1, 2)).toThrow()
    expect(() => player(1, Number.NaN)).toThrow()
  })
})
