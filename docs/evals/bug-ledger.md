# Sims-eval bug ledger

Found by full-match sim detectors (packages/evals/src/detectors.ts). One row per distinct bug. A row is closed only when a failing regression test exists and passes after the fix.

| # | Class | Seed / repro | Severity | Status | Fix | Test |
|---|-------|--------------|----------|--------|-----|------|
| L1 | drowned (agents walk off the rim into the trench, no swim in bot logic) | fuzz vs fuzz seeds 1-4 x 25000: 8-10 per match; BC vs BC 91-98% of deaths | high (dominant self-death) | open, OBS v3 side probes approved by judge | OBS v3 dropF/R/B/L | pending |
| L2 | fire-dead on usp (fuzz seed 1, agent 11, tick 4331) | n/a | closed: NOT a sim bug. A scope press on a silencer-capable gun toggles the silencer and the reference locks the trigger for toggleSeconds (usp 3.0 s); the fuzz agent pressed scope then fire. Detector fixed to honor the lock | detector fix | test: does not call a usp fire-dead during the reference silencer toggle lock |
| L3 | knife swing has no event (misses silent) | root-caused by implementer 10 | medium | fix PR in flight | melee events + client presentation | pending |

## Detector false positives (fixed in the detectors, not sim bugs)
- knife ammo sentinel -1 read as out-of-range
- semi-auto held fire counted as fire-dead (needs a release between shots)
- dead-body water drift counted as dead-moving (now displacement based)
- usp silencer toggle lock (3.0 s) and AWP refire/deploy counted as fire-dead (per-weapon window and toggle holdoff)

## Pre-flight checks to add
- Armoury pickup parity (judge row 1.178): m4a1 30-round grant matches the armoury ammo rule and pickup opportunity is the same on both games.
