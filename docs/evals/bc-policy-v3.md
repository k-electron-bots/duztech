# bc-policy-v3: frozen eval policy (artifact + provenance)

Frozen behavior-cloned MLP policy for the cross-platform sim-v-sim eval-hours workstream
(judge BUILD (c) OBS_VERSION 4 ruling and step 4 qualification, relayed by Main 2026-12-11).
One-time distillation of existing bot-match recordings as training data; no bot AI participates
in an eval match. This artifact CLEARED the scaffolding-acceptance bar (spec 012) - that is a
qualification statement only: it says nothing about deployed revision, bridge v4 status, or
accumulated eval hours.

## Artifact

- Weights: `packages/evals/weights/bc-v3.json` (biome-formatted, Weights version 1, OBS_VERSION 4, FEATURES 56, hidden [64,64])
- SHA-256 (over the biome-formatted file bytes): `d099e802f20f912c5af733c6a074bfaa6c4d2b0cb2799d07159205637ce1861c`
- Frozen: any retrain produces a new artifact version, never an edit of this file. bc-v1 (OBS 3) stays frozen and valid.
- Historical metadata: the file's `_meta.recipe` reads "bc-v2 w W=1 hidden=64,64" because the artifact was trained
  by the (uncommitted) bc-train-v2.ts lever script at W=1, where its optional per-sample weight hook is a
  mathematical no-op (`boostedShare` 0). The committed reproducer below calls plain `trainBC` with no weight hook
  and reproduces this artifact exactly (see Deterministic comparison). `_meta.ms` is wall clock and varies per run.

## Exact reproduction

Working directory: the repo root. Toolchain used: node v22.23.5, pnpm 9.0.0 (packageManager `pnpm@9.0.0`).

```
pnpm --filter @duztech/evals exec tsx scripts/bc-train-v3.ts <out.json> 10 64,64
npx biome format --write <out.json>   # before hashing; the frozen hash is over the formatted bytes
```

- 6 recorded bot matches (recordBotMatch), seeds 100-105, difficulty 2, 15000 ticks each - the SAME frozen
  recordings as bc-v1/bc-v2, REGENERATED deterministically on every default run; observations flow through the
  current v4 builder (FEATURES 56, incl. the two aim scalars).
- No silent cache: the script ignores any pre-existing cache unless `--cache PATH` is passed, and a passed cache
  must carry its recipe (seeds 100-105, 15000 ticks, difficulty 2, FEATURES 56) and per-sample widths matching the
  current FEATURES; anything else is refused. `--write-cache PATH` writes such a versioned cache.
- 76,209 (features, action) samples at the decision cadence (20 Hz); 90/10 train/held-out split (68,588 train).
- trainBC seed 1, hidden [64,64], 10 epochs, PLAIN unweighted loss (no weight option).
- trainLoss 0.4881 -> 0.3404; heldOutLoss 0.3752.

## Deterministic comparison (not byte identity)

The reproduce command does NOT promise byte-identical output: `_meta.ms` is wall clock and `_meta.recipe` is the
historical label. The trainer prints a `deterministicComparison` against the frozen artifact requiring EXACT
equality of: `version`, `obsVersion`, the full `layers` tree, and the deterministic `_meta` fields
(`samples`, `boostedShare`, `heldOut`, `losses`); it exits nonzero on any diff. Verified for this artifact:
match true, no diffs (run of the committed reproducer at the PR head). The frozen distributable hash
(SHA-256 above, over the biome-formatted bytes) is a separate pin, asserted by
`packages/evals/test/bc-v3-artifact.test.ts`.

## Qualification probe (the acceptance bar, spec 012: >=1 gun kill in >=3 of 5 probe seeds, 5-sim-min matches, policy vs itself)

bc-v3 vs bc-v3 through probe-fire.ts (lockstep, 30,000 ticks per probe seed, probe seeds 1-5),
run from apps/server with SOURCE_REV set to the revision under test:
`cd apps/server && SOURCE_REV=<rev> npx tsx ../../packages/evals/scripts/probe-fire.ts <bc-v3.json> <bc-v3.json> <dir> 1 5 30000`

Committed machine-readable evidence: `packages/evals/evidence/bc-v3-qualification.json`
(artifact SHA-256, actual checkout HEAD at probe time, per-seed tallies and per-kill weapon
classifications; two probe runs - seeds 1-3 and 4-5 - on identical compact bytes equivalent to the
formatted artifact, merged mechanically; the probed file is JSON-identical to, not byte-identical
with, the formatted frozen file).

A kill event (killer != victim) counts as a GUN kill only when its authoritative weapon id is one of
the game's firearm ids (every WEAPONS class except "knife"; world causes never classify). hitgroup is
retained per kill for audit but never classifies - a known hitgroup cannot exclude melee. Regenerated
per-seed outcomes (all kill events weapon-classified; zero non-gun kills in every seed):

| Probe seed | Gun kills | Kill detail (weapon, hitgroup, shots) | Drowned detector hits |
| --- | --- | --- | --- |
| 1 | 3 | m4a1 head (18), usp head (19), m4a1 head (38) | 30 |
| 2 | 1 | glock18 head (5) | 22 |
| 3 | 0 | - | 22 |
| 4 | 2 | m4a1 chest (35), m4a1 arms (11) | 21 (+1 out-of-map self-death) |
| 5 | 2 | usp legs (37), m4a1 legs (11) | 29 |

Result: 4/5 probe seeds with >=1 gun kill - the bar (>=3/5) is CLEARED. This matches the provisional
lane-reported result; the kill counts were always per-seed, but the auxiliary fire/decision/enemy counters
previously reported accumulated across seeds (a probe-fire.ts bug, fixed; the per-seed counters in the
committed evidence are the correct ones). An earlier hitgroup-based classification was replaced by the
authoritative weapon id after review (a known hitgroup cannot exclude knife); the measured result is
unchanged under the stricter rule.

## Measured caveats (retained; the bar is cleared as written, nothing more)

- Kills remain spray-y: 5-38 shots to kill across seeds; fire-decision aim error median ~82-102 degrees, so the
  v4 aim features did not fix aim alignment.
- Probe seed 3 produced zero gun kills.
- Drownings still dominate deaths (21-30 drowned hits per probe seed; the arena water trench, cf. row 1.223).
