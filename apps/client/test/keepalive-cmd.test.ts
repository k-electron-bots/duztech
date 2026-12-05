import { describe, expect, it } from 'vitest'
import { keepaliveCmd } from '../src/cmd'

// Row E34: the client streams neutral keepalive cmds while dead or in the lobby, so the
// server's 30 s silence drop only ever hits a truly unresponsive client (a hidden tab stops
// rAF, so no keepalives flow and the seat drops - the judge-ratified default). The reference
// streams usercmds in all states. Keepalives are seq'd like any cmd but carry zero movement,
// no buttons and the current view angles, and never enter the prediction pending list.

describe('E34 keepalive cmd', () => {
  it('is neutral: zero movement, no buttons, no one-shots, current view angles, own seq', () => {
    const c = keepaliveCmd({ seq: 42, yaw: 40, pitch: -10 })
    expect(c.seq).toBe(42)
    expect(c.yaw).toBe(40)
    expect(c.pitch).toBe(-10)
    expect(c.forward).toBe(0)
    expect(c.side).toBe(0)
    expect(c.jump).toBe(false)
    expect(c.duck).toBe(false)
    expect(c.walk).toBe(false)
    expect(c.fire).toBe(false)
    expect(c.firePresses ?? 0).toBe(0)
    expect(c.reload).toBe(false)
    expect(c.scope).toBe(false)
    expect(c.drop).toBe(false)
    expect(c.suicide).toBe(false)
    expect(c.flashlight).toBe(false)
    expect(c.slot).toBe(0)
    expect(c.lastinv).toBe(false)
  })
})
