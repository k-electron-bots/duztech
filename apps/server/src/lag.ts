// Rows E26-E28 (tooling): deterministic added latency, packet loss, and jitter injected on the
// real transport, per stream. Seeded PRNGs make every test run reproduce exactly; inbound and
// outbound draw from independent streams so interleaving one direction never shifts the other.

export interface LagOpts {
  /** E26: fixed one-way added delay in ms. */
  latencyMs?: number
  /** E27: drop probability per message per stream (0..1). A lost message is never delivered. */
  lossRate?: number
  /** E28: max added variable delay in ms, drawn per message (breaks FIFO, like real jitter). */
  jitterMs?: number
  /** PRNG seed; per-connection instances derive their seeds from it. */
  seed?: number
}

/** mulberry32: tiny deterministic PRNG so scripted test runs reproduce exactly.
 * Exported for the frozen-sequence pin in lag.test.ts. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface Lag {
  inbound(run: () => void): void
  outbound(run: () => void): void
}

export function makeLag(opts: LagOpts = {}): Lag {
  const latency = opts.latencyMs ?? 0
  const loss = opts.lossRate ?? 0
  const jitter = opts.jitterMs ?? 0
  const seed = opts.seed ?? 1
  const rin = mulberry32(seed * 2 + 1)
  const rout = mulberry32(seed * 2 + 2)
  const wrap = (rand: () => number) => (run: () => void) => {
    if (loss > 0 && rand() < loss) return // E27: lost, never delivered
    const d = latency + (jitter > 0 ? rand() * jitter : 0) // E26 base + E28 jitter
    if (d <= 0) return run()
    setTimeout(run, d)
  }
  return { inbound: wrap(rin), outbound: wrap(rout) }
}
