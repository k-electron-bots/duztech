# Sims-eval bug ledger

Found by full-match sim detectors (packages/evals/src/detectors.ts). One row per distinct bug. A row is closed only when a failing regression test exists and passes after the fix.

| # | Class | Seed / repro | Severity | Status | Fix | Test |
|---|-------|--------------|----------|--------|-----|------|
| L1 | drowned (agents walk off the rim into the trench, no swim in bot logic) | fuzz vs fuzz seeds 1-4 x 25000: 8-10 per match; BC vs BC 91-98% of deaths | high (dominant self-death) | REOPENED: the judge withdrew the harness-artifact closure; linked to fidelity row 1.223 (drowning parity). Implementer 11 owns the mechanism and nav entry. OBS v3 side probes remain | OBS v3 dropF/R/B/L | pending |
| L2 | fire-dead on usp (fuzz seed 1, agent 11, tick 4331) | n/a | closed: NOT a sim bug. A scope press on a silencer-capable gun toggles the silencer and the reference locks the trigger for toggleSeconds (usp 3.0 s); the fuzz agent pressed scope then fire. Detector fixed to honor the lock | detector fix | test: does not call a usp fire-dead during the reference silencer toggle lock |
| L3 | knife swing has no event (misses silent) | root-caused by implementer 10 | medium | fix PR in flight | melee events + client presentation | pending |
| L4 | void-fall: a live bot walks off the high platform edge (z 224, x about -2700) and falls to z -2050 and below, alive, never dying (hunt seed 603 bot 1103 tick ~2900; 4 hits in 15 seeds, 3 of them in the same x -2800..-3079 band) | packages/evals/scripts/bot-hunt.ts WATCH=1103:2700 seed 603 | medium | triage: bot nav walks off the edge (bots lane). Open oracle question: what does the reference do to a player below the world floor (kill plane)? Needs the rig | none | pending |
| L5 | action-stuck: bots with movement input and speed under 5 for 3 s (6 hits in 15 seeds: seeds 351, 353, 603, 604, 851 x2; at (-1249,-448,0), (-1250,-436,0), (-2318,-1027,224), (-2690,-299,224), (-2254,-1026,224)) | seed 351 tick 6380 bot 1001 | low-medium | triage: wedge on geometry or bot stuck monitor timing; not yet oracle-checked | none | pending |
| L6 | round never ends: 7 of the first 15 seeds end the 100000-tick match with an open round over 30000 ticks (seed 601: 93601 ticks, two bots, one camping still at -910,-855,224) | seed 601 | medium (bot stalemate, not a sim bug by itself: rounds end only by elimination, ledger 1.46) | triage: bot hunting behavior when nobody engages (bots lane); no clock-end assumption | row 1.221 fix (equip-best after empty weapon), PR pending; open-round count to be re-measured after merge | pending |
| L7 | knife-hold-long (bots hold the knife 15 s with a loaded gun) | seed 103 tick 2099 | none | closed: oracle-faithful design. Bot safe time is 15 + 5 x aggression s after the freeze end and the knife stays out in it (botcamp.ts [R]). The detector threshold is now 22 s | detector threshold | n/a |

Note: the hunt harness (packages/evals/scripts/bot-hunt.ts) hands random primaries to about half the bots each round. That is a coverage device, not an oracle claim: nothing about the reference's loadouts or weapon frequency is asserted from hunt runs.

## Detector false positives (fixed in the detectors, not sim bugs)
- knife ammo sentinel -1 read as out-of-range
- semi-auto held fire counted as fire-dead (needs a release between shots)
- dead-body water drift counted as dead-moving (now displacement based)
- usp silencer toggle lock (3.0 s) and AWP refire/deploy counted as fire-dead (per-weapon window and toggle holdoff)

## Pre-flight checks to add
- Armoury pickup parity (judge row 1.178): m4a1 30-round grant matches the armoury ammo rule and pickup opportunity is the same on both games.
