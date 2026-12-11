# bc-policy-v1: frozen eval policy (artifact + provenance)

Frozen behavior-cloned MLP policy for the cross-platform sim-v-sim eval-hours workstream
(judge rulings 2026-12-10, relayed by Main ~8:15 PM). One-time distillation of existing bot-match
recordings as training data; no bot AI participates in an eval match.

## Artifact

- Weights: `packages/evals/weights/bc-v1.json` (formatted size on disk, Weights version 1, OBS_VERSION 3, FEATURES 54, hidden [64])
- SHA-256: `ccc1a1d76e139c44fe7f912fe0ad6878a310ad804f4b28ee842eb1551f28c83d`
- Frozen: any retrain produces a new artifact version, never an edit of this file.

## Training config (exact reproduction)

`pnpm --filter @duztech/server exec tsx ../../packages/evals/scripts/bc-run.ts <out> 6 15000 10`
- 6 recorded bot matches (recordBotMatch), seeds 100-105, difficulty 2, 15000 ticks each
- 84,677 (features, action) samples at the decision cadence (20 Hz); observation through the same obs.ts gating a policy sees
- 90/10 train/held-out split; trainBC seed 1, hidden [64], 10 epochs
- trainLoss 0.5294 -> 0.3775; heldOutLoss 0.4208

## Determinism shakedown (prerequisite for cross-platform comparison, judge 12-10)

bc-v1 vs bc-v1 through dry-run.ts, seed 1, 30000 ticks, two independent runs: per-seed aggregate
(m1.json) and detector hits (hits1.txt) BYTE-IDENTICAL across runs. The policy's variance comes only
from the seeded Bernoulli sampling in decode (agentSeed per run/cell/agent); same weights + same seed
give the same inputs on either game by construction. Temperature: implicit 1.0 (no logit scaling);
the eval-match harness carries a declared temperature field and logs it per match (scaffolding PR).

## Kill profile caveat (measured, flag for the judge)

5-sim-minute probes (30000 ticks, bc-v1 vs bc-v1, seeds 1-3; bc-v1 vs random, seed 1): rounds END
normally (2-3 rounds per 5 min, CT sweep in all four), but gun kills = 0 in every probe - the
eliminations are drownings (30, 32, 7 drowned detector hits; the arena water trench, cf. row 1.223).
If the 1.355 kills-band re-measurement needs gun kills at the stock rate, this policy as trained does
not produce them at 5-minute match lengths; options (judge call): longer round caps, a teacher mix
weighted toward firefight recordings, or accept the profile for identity comparison and measure the
band only over gun-kill events when they occur.
