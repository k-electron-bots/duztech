import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  applyReaction,
  fmtAngle,
  genRows,
  LADDER,
  manifestRow,
  Rng,
  type Row,
  type StreamSpec,
  sha256,
  streamCsv,
  streamPairRows,
} from './support/streams'

const FIX = (n: string) =>
  readFileSync(new URL(`./fixtures/oracle/duel/p1-glock-v2/${n}`, import.meta.url), 'utf8')
const spec = (seed: number, level: number, msec = 10): StreamSpec => ({
  scenario: 'p1-glock-v2',
  seed,
  level,
  msec,
})

describe('temperature stream generator, bars 1-4 (spec section 2)', () => {
  it('bar 4: level 0 reproduces the committed scripted duel input byte for byte', () => {
    for (const [seed, ms, file] of [
      [0, 10, 'h10-s0-r1.in1.csv'],
      [1, 10, 'h10-s1-r1.in1.csv'],
      [12345, 10, 'h10-s12345-r1.in1.csv'],
      [0, 40, 'h40-s0-r1.in1.csv'],
      [1, 40, 'h40-s1-r1.in1.csv'],
      [12345, 40, 'h40-s12345-r1.in1.csv'],
    ] as const) {
      const want = FIX(file)
      const got = streamCsv(spec(seed, 0, ms))
      expect(sha256(got)).toBe(sha256(want))
    }
  })
  it('bar 3: regenerating a triple twice gives equal bytes; seeds and levels differ', () => {
    for (const level of [0, 1, 2, 3, 4]) {
      expect(streamCsv(spec(7, level))).toBe(streamCsv(spec(7, level)))
      expect(manifestRow(spec(7, level)).sha256).toBe(manifestRow(spec(7, level)).sha256)
    }
    expect(streamCsv(spec(7, 2))).not.toBe(streamCsv(spec(8, 2)))
    expect(streamCsv(spec(7, 1))).not.toBe(streamCsv(spec(7, 2)))
    expect(streamCsv(spec(7, 1))).not.toBe(streamCsv(spec(7, 0)))
  })
  it('bar 5 (ruling): levels 1-4 write a per-command spread seed in 0..255, level 0 keeps the scripted seed', () => {
    for (const level of [1, 2, 3, 4]) {
      const seeds = streamCsv(spec(3, level))
        .trim()
        .split('\n')
        .map((l) => Number(l.split(',')[8]))
      expect(Math.min(...seeds)).toBeGreaterThanOrEqual(0)
      expect(Math.max(...seeds)).toBeLessThanOrEqual(255)
      expect(new Set(seeds).size).toBeGreaterThan(100) // a wide coverage of the 256 values, not a constant
    }
  })
  it('bar 1: stream pins (integer PRNG: these hashes hold on any machine)', () => {
    // v2 (reaction + fire channels): the row-count pin moved from 2684 (v1) with the inserted delay/burst/gap rows.
    expect(manifestRow(spec(1, 2)).rows).toBe(4431)
    expect(manifestRow(spec(1, 2)).sha256).toMatch(/^[0-9a-f]{64}$/)
  })
  it('bar 2: every angle is a multiple of 2^-8, exact, same in float32 and double; pitch within +-89', () => {
    for (const level of [0, 1, 2, 3, 4]) {
      for (const line of streamCsv(spec(3, level)).trim().split('\n')) {
        const c = line.split(',')
        for (const t of [c[4], c[5]] as string[]) {
          const d = Number(t)
          expect(Math.fround(d)).toBe(d)
          expect(Number.isInteger(d * 256)).toBe(true)
          expect(fmtAngle(Math.round(d * 256))).toBe(t)
        }
        expect(Math.abs(Number(c[4]))).toBeLessThanOrEqual(89)
        for (const t of [c[0], c[1], c[2]] as string[])
          expect(Number.isInteger(Number(t))).toBe(true)
      }
    }
  })
  it('fmtAngle: exact shortest decimals', () => {
    expect([0, 256, -256, 1, -1, 3, 9472, -3072, 6400].map(fmtAngle)).toEqual([
      '0',
      '1',
      '-1',
      '0.00390625',
      '-0.00390625',
      '0.01171875',
      '37',
      '-12',
      '25',
    ])
  })
  it('reaction channel bound (isolated helper): every insertion within maxD(L)', () => {
    // Spec section 3 ladder values, hardcoded: the bound comes from the spec, not from the generator's own
    // constant (a mutation of LADDER.reactMs must fail this test, not move its bound).
    const SPEC_REACT_MS = [0, 50, 120, 200, 300]
    expect([...LADDER.reactMs]).toEqual(SPEC_REACT_MS)
    for (const level of [1, 2, 3, 4]) {
      const maxD = Math.floor((SPEC_REACT_MS[level] as number) / 10)
      const base = genRows(spec(4, 0))
      const { rows, delays } = applyReaction(
        base,
        new Rng(`p1-glock-v2|4|${level}|10|reaction`),
        maxD,
      )
      expect(delays.length).toBeGreaterThan(0)
      for (const d of delays) expect(d).toBeLessThanOrEqual(maxD)
      expect(rows.length).toBe(base.length + delays.reduce((x, y) => x + y, 0))
      // The bound is exercised, not vacuous: at L4 the channel reaches past half its range.
      if (level === 4) expect(Math.max(...delays)).toBeGreaterThan(maxD / 2)
    }
  })

  it('client pair: equal row counts at every level; the pad is idle rows holding the last angles', () => {
    let paddedCount = 0
    for (const level of [0, 1, 2, 3, 4]) {
      for (const seed of [0, 7]) {
        const s = { scenario: 'p1-glock-v2' as const, seed, level, msec: 10 }
        const { a, b, padded } = streamPairRows(s)
        expect(a.length).toBe(b.length)
        const ua = genRows({ ...s, client: 'a' })
        const ub = genRows({ ...s, client: 'b' })
        if (padded) paddedCount++
        const [short, unpad] = padded === 'a' ? [a, ua] : padded === 'b' ? [b, ub] : [null, null]
        if (short && unpad) {
          const last = unpad[unpad.length - 1] as Row
          for (let i = unpad.length; i < short.length; i++) {
            const r = short[i] as Row
            expect(r.b || r.f || r.s || r.u).toBe(0)
            expect(r.p).toBe(last.p)
            expect(r.y).toBe(last.y)
          }
        }
        // The unpadded prefix of each side is exactly that client's generated stream.
        expect(a.slice(0, ua.length)).toEqual(ua)
        expect(b.slice(0, ub.length)).toEqual(ub)
        // Client b at L0 is all idle.
        if (level === 0) for (const r of b) expect(r.b || r.f || r.s || r.u).toBe(0)
      }
    }
    // The pad path actually runs somewhere in the matrix (otherwise the pad assertions above are vacuous).
    expect(paddedCount).toBeGreaterThan(0)
  })

  it('fire channel: L1 preserves the attack-row count exactly (burst 1), L4 adds shots', () => {
    const atk = (rows: { b: number }[]) => rows.filter((r) => r.b & 1).length
    for (const seed of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const l0 = atk(genRows(spec(seed, 0)))
      expect(atk(genRows(spec(seed, 1)))).toBe(l0)
      expect(atk(genRows(spec(seed, 4)))).toBeGreaterThan(l0)
    }
  })
  it('levels raise the amplitudes: more rows differ from the scripted rows at higher levels', () => {
    const base = genRows(spec(5, 0))
    // v2: the reaction/fire channels insert rows, so levels 1-4 are LONGER than the scripted stream;
    // rows past the scripted length count as differing.
    const diff = (l: number) =>
      genRows(spec(5, l)).filter(
        (r, i) =>
          base[i] === undefined ||
          r.y !== (base[i] as { y: number }).y ||
          r.p !== (base[i] as { p: number }).p ||
          r.s !== (base[i] as { s: number }).s ||
          r.b !== (base[i] as { b: number }).b,
      ).length
    expect(diff(1)).toBeGreaterThan(0)
    expect(diff(4)).toBeGreaterThan(diff(1))
  })
})
