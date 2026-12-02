import { describe, expect, it } from 'vitest'
import { ROOM_ALPHABET, parseClientMsg } from '../src'

const cmd = {
  seq: 1,
  forward: 1,
  side: 0,
  jump: false,
  duck: false,
  walk: false,
  yaw: 10,
  pitch: 0,
  fire: false,
  reload: false,
  scope: false,
  slot: 0,
  viewTick: 0,
}

describe('protocol seam', () => {
  it('accepts valid messages', () => {
    expect(parseClientMsg(JSON.stringify({ t: 'create', name: 'Karim' }))).toEqual({
      t: 'create',
      name: 'Karim',
    })
    expect(parseClientMsg(JSON.stringify({ t: 'join', code: 'BCDFG', name: 'x' }))?.t).toBe('join')
    expect(parseClientMsg(JSON.stringify({ t: 'input', cmds: [cmd] }))?.t).toBe('input')
  })
  it('rejects junk, bad codes, out-of-range aim and oversize batches', () => {
    expect(parseClientMsg('not json')).toBeNull()
    expect(parseClientMsg(JSON.stringify({ t: 'join', code: 'abc', name: 'x' }))).toBeNull()
    expect(
      parseClientMsg(JSON.stringify({ t: 'input', cmds: [{ ...cmd, pitch: 200 }] })),
    ).toBeNull()
    expect(parseClientMsg(JSON.stringify({ t: 'input', cmds: Array(11).fill(cmd) }))).toBeNull()
    expect(parseClientMsg(JSON.stringify({ t: 'create', name: '' }))).toBeNull()
  })
  it('room code alphabet has no vowels or lookalikes', () => {
    expect(ROOM_ALPHABET).not.toMatch(/[AEIOUY01]/)
  })
})
