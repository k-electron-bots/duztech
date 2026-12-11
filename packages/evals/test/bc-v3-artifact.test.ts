import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FEATURES, forward, rng, type Weights } from '../src/policy'

/**
 * Frozen bc-v3 artifact pin (judge step 4, 2026-12-11): the qualified OBS v4 policy.
 * Hash is recorded over the biome-formatted file bytes; the forward vector pins the
 * artifact + forward pass together, so a decoder/builder drift fails here, not downstream.
 * Provenance: docs/evals/bc-policy-v3.md. bc-v1 stays frozen and valid (spec 012).
 */
const FILE = new URL('../weights/bc-v3.json', import.meta.url)
const HASH = 'd099e802f20f912c5af733c6a074bfaa6c4d2b0cb2799d07159205637ce1861c'

describe('frozen bc-v3 artifact', () => {
  const bytes = readFileSync(FILE)
  const w = JSON.parse(bytes.toString('utf8')) as Weights

  it('matches its recorded SHA-256', () => {
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(HASH)
  })

  it('is an OBS v4, 56-feature, [64,64] artifact', () => {
    expect(w.obsVersion).toBe(4)
    expect(w.layers.map((l) => l.w.length)).toEqual([64, 64, 12])
    expect(w.layers[0]?.w[0]?.length).toBe(FEATURES)
    expect(FEATURES).toBe(56)
  })

  it('forward on the spec-012 conformance input matches the pinned logits', () => {
    const r = rng(7)
    const x = Array.from({ length: FEATURES }, () => r() * 2 - 1)
    const out = forward(w, x)
    const pinned = [
      -0.5665675968290341, -0.7561481649499171, 0.0027193390482382267, -0.02702871518329515,
      2.7998596323522245, 9.81494212150091, -1.9641412296149514, 5.80955953273433,
      1.9656170052443251, 2.8003331027816163, 5.2602854271801345, -6.981986605440512,
    ]
    expect(out).toHaveLength(12)
    out.forEach((v, i) => {
      expect(v).toBeCloseTo(pinned[i] as number, 12)
    })
  })
})
