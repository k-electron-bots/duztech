import { afterEach, describe, expect, it, vi } from 'vitest'
import { startServer } from '../src/server'

// Lockstep is a test-only pacing mode: gated by env AND option, default off, and it never changes tick semantics.

describe('lockstep pacing gate', () => {
  const prev = process.env.DUZ_TEST_LOCKSTEP
  afterEach(() => {
    if (prev === undefined) delete process.env.DUZ_TEST_LOCKSTEP
    else process.env.DUZ_TEST_LOCKSTEP = prev
  })

  it('is refused without the env gate', () => {
    delete process.env.DUZ_TEST_LOCKSTEP
    expect(() => startServer(18201, { lockstep: true })).toThrow(/test-only/)
  })

  it('default mode has no step() driver and keeps its wall-clock loop', () => {
    delete process.env.DUZ_TEST_LOCKSTEP
    const srv = startServer(18202)
    try {
      expect(() => srv.step(1)).toThrow(/lockstep/)
    } finally {
      srv.stop()
    }
  })

  it('with the gate, step(n) runs exactly n ticks of each room and nothing runs between steps', async () => {
    process.env.DUZ_TEST_LOCKSTEP = '1'
    const srv = startServer(18203, { lockstep: true })
    try {
      const { Room } = await import('@duztech/room')
      const room = new Room('LOCKS', 1, () => 0)
      srv.rooms.set('LOCKS', room)
      const tick = vi.spyOn(room, 'tick')
      await new Promise((r) => setTimeout(r, 120))
      expect(tick).toHaveBeenCalledTimes(0) // no wall-clock loop
      srv.step(25)
      expect(tick).toHaveBeenCalledTimes(25)
    } finally {
      srv.stop()
    }
  })
})
