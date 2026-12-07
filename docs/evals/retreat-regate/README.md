# #593 retreat re-gate, harness pool

Harness: packages/evals/scripts/bot-hunt.ts from PR #671 (merged locally into both arms), seeds 2001-2067, 100000 ticks, one process per seed. main/ = origin/main at 52b2805-era (10:46 PM, 2026-12-06) plus harness; retreat/ = bots/retreat 3933160 plus harness. Each file is the seed's JSONL (stats line with roundTicks, openTail, endState).
compare.py pairs seeds and counts open tails (> 30000 ticks) and retreating survivors; out-of-map survivors (z < -2048) are separated by the second script block run in the session (see the numbers in the report: main 7 of 60 in-map retreating wedge seeds, #593 0 of 60).
Seeds only partly paired: 7 seeds missing from one arm at the time of the first count.
