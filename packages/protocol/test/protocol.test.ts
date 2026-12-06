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
  it('accepts drop as an optional boolean (older clients omit it) and rejects a non-boolean', () => {
    expect(parseClientMsg(JSON.stringify({ t: 'input', cmds: [{ ...cmd, drop: true }] }))?.t).toBe(
      'input',
    )
    expect(
      parseClientMsg(JSON.stringify({ t: 'input', cmds: [{ ...cmd, drop: 'yes' }] })),
    ).toBeNull()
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
  it('firePresses: accepts 0, 1 and 255; omitted is fine; rejects negative, >255, float, NaN-ish', () => {
    const ok = (v: unknown) =>
      parseClientMsg(JSON.stringify({ t: 'input', cmds: [{ ...cmd, firePresses: v }] }))
    for (const v of [0, 1, 255]) expect(ok(v)).not.toBeNull()
    expect(parseClientMsg(JSON.stringify({ t: 'input', cmds: [cmd] }))).not.toBeNull()
    for (const v of [-1, 256, 1.5, null, 'NaN', '3'] as unknown[]) expect(ok(v)).toBeNull()
    // JSON cannot carry NaN: a raw NaN token is a parse failure
    expect(parseClientMsg('{"t":"input","cmds":[{"firePresses":NaN}]}')).toBeNull()
  })
})

describe('bots message (spec 007)', () => {
  const parse = (m: unknown) => parseClientMsg(JSON.stringify(m))
  it('carries the team max (1..6), the fill toggle and an optional difficulty (0..3)', () => {
    expect(parse({ t: 'bots', max: 4, fill: true, difficulty: 3 })).toEqual({
      t: 'bots',
      max: 4,
      fill: true,
      difficulty: 3,
    })
    expect(parse({ t: 'bots', max: 1, fill: false })?.t).toBe('bots')
  })
  it('rejects a max outside 1..6, fractions, a non-boolean fill, a bad difficulty and the old per-side shape', () => {
    expect(parse({ t: 'bots', max: 0, fill: true })).toBeNull()
    expect(parse({ t: 'bots', max: 7, fill: true })).toBeNull()
    expect(parse({ t: 'bots', max: 1.5, fill: true })).toBeNull()
    expect(parse({ t: 'bots', max: 3, fill: 1 })).toBeNull()
    expect(parse({ t: 'bots', max: 3, fill: true, difficulty: 4 })).toBeNull()
    expect(parse({ t: 'bots', T: 2, CT: 2 })).toBeNull()
  })
})
