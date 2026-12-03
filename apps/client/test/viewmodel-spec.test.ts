import { describe, expect, it } from 'vitest'
import { SILENCEABLE, hasSilencer, viewKind, viewParts } from '../src/viewmodel-spec'

const HELD = ['usp', 'glock18', 'm4a1', 'awp', 'knife']
const sig = (id: string, s = false) =>
  viewParts(id, s)
    .map((p) => `${p.name}:${p.size}:${p.pos}`)
    .join('|')

describe('viewmodel shapes (#16)', () => {
  it('maps the held sim weapon ids to their own kind, unknown ids to generic', () => {
    expect(HELD.map(viewKind)).toEqual(['usp', 'glock', 'm4a1', 'awp', 'knife'])
    expect(viewKind('ak47')).toBe('generic')
  })

  it('every held weapon has a distinct silhouette (different box layout)', () => {
    const sigs = new Set(HELD.map((id) => sig(id)))
    expect(sigs.size).toBe(HELD.length)
  })

  it('the USP and M4A1 gain a silencer only when it is fitted, and look different', () => {
    for (const id of ['usp', 'm4a1']) {
      expect(hasSilencer(viewParts(id, false))).toBe(false)
      expect(hasSilencer(viewParts(id, true))).toBe(true)
      expect(sig(id, true)).not.toBe(sig(id, false))
    }
    expect(SILENCEABLE).toEqual(['usp', 'm4a1'])
  })

  it('the silencer extends past the unsilenced muzzle (muzzle is at -z)', () => {
    const front = (id: string, s: boolean) =>
      Math.min(...viewParts(id, s).map((p) => p.pos[2] - p.size[2] / 2))
    expect(front('usp', true)).toBeLessThan(front('usp', false))
    expect(front('m4a1', true)).toBeLessThan(front('m4a1', false))
  })

  it('silenced is ignored for weapons that cannot carry one', () => {
    for (const id of ['glock18', 'awp', 'knife', 'ak47']) expect(sig(id, true)).toBe(sig(id, false))
  })
})
