import { describe, expect, it } from 'vitest'
import { materialOfTexture } from '../src/penetration'

// PM_FindTextureType (pm_shared.cpp:136-166) returns CHAR_TEX_CONCRETE for any name absent from
// materials.txt (exact case-insensitive match, no prefixes). The 12-03 census recorded Az*, out_rk5
// and game_fj2dk absent; OUT_SNBAG2 = dirt. PM_TraceTexture (pm_shared.cpp:360-368) strips a
// leading -N/+N pair, then one of { ! ~ space.
describe('arena texture census resolves by the default-class rule', () => {
  const concrete = [
    'AzGrass',
    'AzGrnd',
    'AzDirt',
    '-0AzDirt',
    '-1AzDirt',
    '-2AzDirt',
    '-3AzDirt',
    'out_rk5',
    '-0out_rk5',
    '-1out_rk5',
    '-2out_rk5',
    '-3out_rk5',
    'AzTrim',
    'AzWll',
    '-0AzWll',
    '-1AzWll',
    'AzStatA',
    '-0game_fj2dk',
    '-1game_fj2dk',
  ]
  for (const t of concrete)
    it(`${t} is concrete`, () => expect(materialOfTexture(t)).toBe('concrete'))
  it('out_snbag2 is dirt, matched case-insensitively like Q_strnicmp', () => {
    expect(materialOfTexture('out_snbag2')).toBe('dirt')
    expect(materialOfTexture('OUT_SNBAG2')).toBe('dirt')
    expect(materialOfTexture('+3Out_SnBag2')).toBe('dirt')
  })
  it('strips the engine prefixes: -N/+N pair, then one of { ! ~ space', () => {
    expect(materialOfTexture('{out_snbag2')).toBe('dirt')
    expect(materialOfTexture('-0!out_snbag2')).toBe('dirt')
    expect(materialOfTexture('+A~out_snbag2')).toBe('dirt')
  })
  it('a prefixed name does not match by suffix (no prefix matching)', () => {
    expect(materialOfTexture('xout_snbag2')).toBe('concrete')
    expect(materialOfTexture('out_snbag22')).toBe('concrete')
  })
})
