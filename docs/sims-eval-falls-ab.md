# Sims-eval out-of-map hits (A/B arm B, a3019af)

Hunt: packages/evals/scripts/bot-hunt-ab.ts (hunt-triage version), seeds 2001-2067, 100000 ticks each, one process per seed. Reproduce one hit: from apps/server, `WATCH=<bot>:<tick-700> WATCH_EVERY=1 npx tsx ../../packages/evals/scripts/bot-hunt-ab.ts /tmp/o.jsonl <seed> <seed> <hitTick+3>`.
Detector threshold is a harness rule (packages/evals/src/detectors.ts: z < -2048), not a sim rule. The oracle has no kill plane (docs/plateau-lip-walkoff.md, #651): bots that leave a lip fall alive.
Tree predates the footprint filter (implementer 12), so these counts are the before figure. 13 hits over 67 seeds. 'Cause' is damage ticks in the 150 ticks before to 60 after the last grounded tick (knockback) or none (walk-off). Probe list for the oracle.

| seed | bot | lip | hit tick | last grounded (tick x y z) | vz after leaving | hspeed after leaving | cause | first z below plateau (tick x y z) | final |
|---|---|---|---|---|---|---|---|---|---|
| 2011 | 1001 | east | 4683 | 4440 -891 -103 224 | -8 | 0 | knockback/damage | 4498 -806 -99 120 | pos -495,-85,-2063 |
| 2012 | 1000 | east | 10701 | 10455 -913 -61 224 | -8 | 0 | knockback/damage | 10520 -812 -36 119 | pos -524,34,-2052 |
| 2017 | 1001 | east | 19146 | 18906 -881 -63 224 | -4 | 84 | walk-off (no damage) | 18961 -846 -93 123 | pos -729,-196,-2052 |
| 2041 | 1000 | east | 19120 | 18880 -964 -1040 224 | -4 | 33 | walk-off (no damage) | 18931 -975 -1052 122 | pos -1018,-1096,-2052 |
| 2008 | 1004 | other | 52965 | 52725 -2040 -1036 224 | -8 | 111 | walk-off (no damage) | 52780 -2099 -1049 121 | pos -2299,-1093,-2062 |
| 2040 | 1100 | other | 31036 | 30795 -2254 -1038 224 | -8 | 119 | walk-off (no damage) | 30854 -2184 -1045 121 | pos -1969,-1066,-2063 |
| 2040 | 1000 | other | 44235 | 43995 -2119 -1029 224 | -8 | 64 | walk-off (no damage) | 44050 -2133 -1062 121 | pos -2179,-1171,-2062 |
| 2056 | 1002 | other | 5355 | 5115 -1312 -1039 224 | -8 | 91 | walk-off (no damage) | 5170 -1362 -1042 121 | pos -1531,-1050,-2062 |
| 2008 | 1103 | west | 9470 | 9188 -2657 37 224 | 260 | 23 | knockback/damage | 9289 -2723 9 123 | pos -2852,-45,-2062 |
| 2008 | 1002 | west | 87615 | 87375 -2700 -44 224 | -8 | 91 | walk-off (no damage) | 87430 -2713 -92 121 | pos -2759,-255,-2062 |
| 2011 | 1101 | west | 43650 | 43410 -2517 -1040 224 | -4 | 20 | walk-off (no damage) | 43461 -2527 -1044 122 | pos -2562,-1057,-2052 |
| 2028 | 1100 | west | 43950 | 43710 -2691 -60 224 | -8 | 0 | knockback/damage | 43765 -2781 -48 122 | pos -3092,-6,-2058 |
| 2049 | 1102 | west | 2298 | 2055 -2690 -464 224 | 8 | 110 | knockback/damage | 2116 -2757 -464 121 | pos -2958,-464,-2063 |

Seeds with the round held open past 30000 ticks by a void survivor (arm B): 2008, 2011, 2012, 2028, 2040, 2041. Seeds open over 30000 ticks, arm B (15): 2008 2009 2011 2012 2016 2017 2024 2025 2028 2040 2041 2048 2054 2057 2065.
