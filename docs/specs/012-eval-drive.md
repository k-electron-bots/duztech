# 012 Eval drive: shared temperature decoder and per-match logging contract

Status: draft (contract only; the eval-match scaffolding is a separate PR). Owner: sims-eval lane.
Judge 12-10: land this as its own small PR ahead of the full scaffolding; the reference-side bridge compiles
against it.

## Goal
Both games - this replica and the stock reference server - run learned-policy matches whose actions are produced
by the SAME decoder function and whose results are logged with the SAME identity fields. A cross-platform
comparison is only meaningful if the two decoders are byte-identical: same weights in, same observations in,
same actions out. This spec pins the decoder, the seeded randomness, the temperature knob and the per-match log
identity fields. The observation side is spec 011 (frozen at OBS_VERSION 3, 54 features) and is not repeated
here.

## Observation version pin
OBS_VERSION = 3, 54 features, as frozen in spec 011. No change is pending. If any feature changes, OBS_VERSION
bumps, `assertWeights` refuses weights built for the old version on both sides, and every frozen weight artifact
is retrained and re-frozen.

## Decoder
Implemented once in `packages/evals/src/policy.ts` (`forward` + `decode`); the reference bridge must implement
the identical function. Input: the 54-feature vector of spec 011 and the frozen weights. The network: layers in
order, each `act(x * W + b)` with `act` = `tanh` for hidden layers and `none` (linear) for the last; OUTPUTS =
13. Decode, per decision step:

- Continuous outputs are clamped to [-1, 1]: `forward` = out[0], `side` = out[1].
- Turning: `dyaw` = clamp(out[2]) * 30 degrees, `dpitch` = clamp(out[3]) * 30 degrees (MAX_TURN_DEG = 30).
- Bernoulli outputs fire, jump, duck, reload, scope (out[4..8], default logit -9 when absent): draw u from the
  seat's seeded stream; the flag is set iff `u < sigmoid(logit / T)`, where T is the declared match temperature
  (default 1.0, T > 0). T = 1 is byte-compatible with pre-temperature weights; lower sharpens toward
  deterministic, higher flattens toward coin flips.
- Slot: argmax over out[9..11], mapped to the protocol values [0, 2, 3] (no change, pistol, knife; the fixed
  default loadout has no primary).

## Seeded randomness
One stream per seat per half. The seat seed derives from the match seed, the cell (half) and the seat index by
integer mixing (policy.ts `agentSeed`, verbatim; all arithmetic unsigned 32-bit):

    let h = 2166136261
    for (const v of [matchSeed, cell, seat]) {
      h ^= v + 0x9e3779b9
      h = Math.imul(h, 16777619)
    }
    return h >>> 0

The draw stream is mulberry32 (policy.ts `rng`, verbatim):

    let a = seed >>> 0
    // per draw:
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296

Draw order per decision is fixed: fire, jump, duck, reload, scope - five draws every decision, in that order,
whether or not the logit is present. Both sides must consume the stream identically or the seeded runs diverge.
These formulas are the contract: the determinism shakedown validated this implementation byte-identical and
bc-v1's decode was frozen against it, so the prose follows the code, never the reverse.

### Conformance vectors
The bridge verifies its import against these; a mismatch is a decoder bug, not a variant:
- `agentSeed(1, 0, 2)` = **2708469125**. (A string FNV-1a over "1:0:2" yields 4050792946 - that value marks the
  wrong formula, not an acceptable alternative.)
- `rng(42)`, first three draws in order: **0.6011037519201636, 0.44829055899754167, 0.8524657934904099**.
  Omitting the second mixing step (`t ^= t + Math.imul(t ^ (t >>> 7), t | 61)`) diverges from the first draw.
- bc-v3 forward (OBS 4 artifact): input x = `rng(7)`'s first 56 draws mapped `v -> v*2 - 1`, output
  `forward(bc-v3, x)` (raw logits, pre-decode): **-0.5665675968290341, -0.7561481649499171, 0.0027193390482382267,
  -0.02702871518329515, 2.7998596323522245, 9.81494212150091, -1.9641412296149514, 5.80955953273433,
  1.9656170052443251, 2.8003331027816163, 5.2602854271801345, -6.981986605440512**. A mismatch marks a
  builder/decoder drift against the frozen artifact, not a variant.

## Cadence
decisionHz 20, cmdsPerMessage 5: each decision's Action applies to the next five ticks and is sent as one input
message carrying a five-command batch. Held fields (forward, side, jump, duck, walk, yaw, pitch, fire, scope,
slot, viewTick) are identical across the five commands; one-shot actions pulse: reload is set on command #0
only and commands 1-4 carry the held decision state (client.ts sendCmds: `reload: a.reload && i === 0`).
Yaw/pitch are applied once per decision, before the batch, not per command. Zero latency, no flood guard.

## Clocks (recorded natively per side)
The two games do not share a clock, and neither side adopts the other's: the replica runs a virtual 100 Hz
clock (10 ms per tick); the reference runs real-time engine frames with 10 ms command msec. The match envelope
records each side's clock natively. Cross-side keying is by decision index and batch index, not clock
equivalence.

## Per-match logging identity fields
Every accumulated eval match records, alongside its outcome fields (defined by the scaffolding spec):
- `weightsHash`: SHA-256 of the frozen weight artifact file (hex).
- `temperature`: the declared T used by the decoder.
- `matchSeed`: the run seed.
- `seatSeeds`: `agentSeed(matchSeed, cell, seat)` for each seat in each half (the halftime swap changes `cell`).
- `obsVersion`: the build's `OBS_VERSION` (3 for bc-v1 matches, 4 for bc-v3 matches).
- `cadence`: { decisionHz: 20, cmdsPerMessage: 5 }.
- `clock`: the side's native clock, per Clocks above: "virtual 10 ms/tick" on the replica, "real-time engine
  frames, 10 ms command msec" on the reference.
A match without these fields does not count toward any accumulation band.

## Handover weights
Initial shared artifact: bc-v1, frozen, committed as `packages/evals/weights/bc-v1.json`, SHA-256
`ccc1a1d76e139c44fe7f912fe0ad6878a310ad804f4b28ee842eb1551f28c83d` (provenance: docs/evals/bc-policy-v1.md).
bc-v1 remains frozen and valid for OBS 3 matches. The weighted bc-v2 levers (firefight weighting, fire-window,
aim-aligned, capacity sweep; judge 12-10) all missed the bar (best 2/5) and stay unfrozen experiments.
Qualified artifact: bc-v3, frozen, committed as `packages/evals/weights/bc-v3.json`, SHA-256
`d099e802f20f912c5af733c6a074bfaa6c4d2b0cb2799d07159205637ce1861c` (provenance: docs/evals/bc-policy-v3.md) -
v4 features from the same frozen recordings, hidden [64,64], plain unweighted training; it CLEARED the bar
(4/5 probe seeds with >=1 gun kill; caveats retained in its provenance) and is eligible for accumulation.
The scaffolding-acceptance bar stands: a policy is eligible for accumulation only after a validation probe
shows at least 1 gun kill in at least 3 of 5 probe seeds at 5-sim-minute matches (same policy vs itself).
