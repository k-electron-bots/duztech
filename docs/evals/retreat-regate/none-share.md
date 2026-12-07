# Retreat spot search: none share and kept-count histogram (B, #593 on #680)

Sim: Default profile, seeds 1-8, 12 bots, t30-150 plus later (15000 ticks), range-1000 searches (retreat check and hide-to-reload callers). Rows in sim-retreat-searches-8seeds.txt: [bot z, spots in reach, kept, closest-evals-that-were-self, closest-evals] per call (the last two count the retreat caller only).
Oracle: retreat-checks.txt, range 1000 only (67 calls; the 26 range-200 calls are the ambush check, #595).

| | oracle | sim |
|---|---|---|
| calls | 67 | 1122 |
| none | 16 (2 bots, run n2, t86-118, channel z -220) | 0 |
| non-none mean kept | 6.76 (51 calls) | 6.89 |
| share kept 1-2 (non-none) | 17.6% | 18.8% |
| kept / in-reach | 31% | 33% |
| calls from z below -100 | 16/67 (23.9%) | 0/1122 |
| Mann-Whitney z, kept counts (non-none) | | 0.18 |
| closest player is the bot itself (retreat caller, 781 evals) | not logged | 42.5% |
| closest-to-enemy drops | not logged | 0 |

Reading: outside the channel the none share is 0/51 vs 0/1122 and the kept-count distributions match. The channel nones (two bots standing in view at z -220) are a separate open row. Closest-to-enemy filter: [R] source-matched, not VERIFIED until the pre-filter capture.
