# bc-policy-v3: frozen eval policy (artifact + provenance)

Frozen behavior-cloned MLP policy for the cross-platform sim-v-sim eval-hours workstream
(judge BUILD (c) OBS_VERSION 4 ruling and step 4 qualification, relayed by Main 2026-12-11).
One-time distillation of existing bot-match recordings as training data; no bot AI participates
in an eval match. This artifact CLEARED the scaffolding-acceptance bar (spec 012) - that is a
qualification statement only: it says nothing about deployed revision, bridge v4 status, or
accumulated eval hours.

## Artifact

- Weights: `packages/evals/weights/bc-v3.json` (biome-formatted, Weights version 1, OBS_VERSION 4, FEATURES 56, hidden [64,64])
- SHA-256 (over the formatted file bytes): `d099e802f20f912c5af733c6a074bfaa6c4d2b0cb2799d07159205637ce1861c`
- Frozen: any retrain produces a new artifact version, never an edit of this file. bc-v1 (OBS 3) stays frozen and valid.
- Note: the file's `_meta.recipe` reads "bc-v2 w W=1 hidden=64,64" - that is the trainer script's own label (the script
  predates the v3 artifact name). W=1 means NO weighting was applied (`boostedShare` 0). The file is byte-exact as trained,
  reformatted only by biome; the hash above is over those formatted bytes.

## Training config (exact reproduction)

`pnpm --filter @duztech/evals exec tsx scripts/bc-train-v2.ts <out> 10 1 w 10 64,64`
- 6 recorded bot matches (recordBotMatch), seeds 100-105, difficulty 2, 15000 ticks each - the SAME frozen recordings
  as bc-v1/bc-v2, regenerated deterministically; observations now flow through the v4 builder (56 features, incl. the
  two aim scalars), so the samples differ from the v3-featured cache while the underlying recordings do not
- 76,209 (features, action) samples at the decision cadence (20 Hz); 90/10 train/held-out split (68,588 train)
- trainBC seed 1, hidden [64,64], 10 epochs, PLAIN unweighted loss (mode w at W=1: every sample weight 1)
- trainLoss 0.4881 -> 0.3404; heldOutLoss 0.3752
- The trainer's optional per-sample weight hook (train.ts, `weight?: (d: Sample) => number`) is committed alongside
  because the trainer references it; at W=1 it is a mathematical no-op and this result does not depend on weighting.

## Qualification probe (the acceptance bar, spec 012: >=1 gun kill in >=3 of 5 probe seeds, 5-sim-min matches, policy vs itself)

bc-v3 vs bc-v3 through probe-fire.ts (lockstep, 30,000 ticks per probe seed, probe seeds 1-5):
`cd apps/server && npx tsx ../../packages/evals/scripts/probe-fire.ts <bc-v3.json> <bc-v3.json> <dir> 1 5 30000`

| Probe seed | Gun kills | First kill (hitgroup, shots, dist2d) |
| --- | --- | --- |
| 1 | 3 | head, 18 shots, 49.5u |
| 2 | 1 | head, 5 shots, 3.3u |
| 3 | 0 | - |
| 4 | 2 | chest, 35 shots, 22.5u |
| 5 | 2 | legs, 37 shots, 10.4u |

Result: 4/5 probe seeds with >=1 gun kill - the bar (>=3/5) is CLEARED. This is the first lever to clear it
(best prior: 2/5 for the [128] and [64,64] capacity variants on v3 features).

## Measured caveats (retained; the bar is cleared as written, nothing more)

- Kills remain spray-y: 5-37 shots to kill across seeds; fire-decision aim error median ~82-102 degrees, so the
  v4 aim features did not fix aim alignment.
- Probe seed 3 produced zero gun kills.
- Drownings still dominate deaths (21-30 drowned hits per probe seed; the arena water trench, cf. row 1.223).
