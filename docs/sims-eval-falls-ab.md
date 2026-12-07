# Sims-eval out-of-map hits (A/B arm B, a3019af)

Status: MEASURED (seed list and repro committed here). Not VERIFIED against the oracle. This is the "before" figure for the bar of 0 fall-into-void per 120 seeds.
Tick basis: sim ticks (100 per second), not rig rows. Detector: packages/evals/src/detectors.ts out-of-map rule (z < -2048), version at a3019af.

Hunt: packages/evals/scripts/bot-hunt-ab.ts (hunt-triage version), seeds 2001-2067, 100000 ticks each, one process per seed. Reproduce one hit: from apps/server, `WATCH=<bot>:<tick-700> WATCH_EVERY=1 npx tsx ../../packages/evals/scripts/bot-hunt-ab.ts /tmp/o.jsonl <seed> <seed> <hitTick+3>`.
Detector threshold is a harness rule (packages/evals/src/detectors.ts: z < -2048), not a sim rule. The oracle has no kill plane (docs/plateau-lip-walkoff.md, #651): bots that leave a lip fall alive.
Tree predates the footprint filter (implementer 12), so these counts are the before figure. 13 hits over 67 seeds. Lip: east/west are the plateau ends, south is the plateau's south edge (y near -1036). 'Cause' is a stated tolerance of this table, not a source value: damage ticks in the 150 ticks before to 60 after the last grounded tick (knockback) or none (walk-off); a walk-off row may still include a bot that was damaged outside that window. Probe list for the oracle.

| seed | bot | lip | hit tick | last grounded (tick x y z) | vz after leaving | hspeed after leaving | cause | first z below plateau (tick x y z) | final |
|---|---|---|---|---|---|---|---|---|---|
| 2011 | 1001 | east | 4683 | 4440 -891 -103 224 | -8 | 0 | knockback/damage | 4498 -806 -99 120 | pos -495,-85,-2063 |
| 2012 | 1000 | east | 10701 | 10455 -913 -61 224 | -8 | 0 | knockback/damage | 10520 -812 -36 119 | pos -524,34,-2052 |
| 2017 | 1001 | east | 19146 | 18906 -881 -63 224 | -4 | 84 | walk-off (no damage) | 18961 -846 -93 123 | pos -729,-196,-2052 |
| 2041 | 1000 | south | 19120 | 18880 -964 -1040 224 | -4 | 33 | walk-off (no damage) | 18931 -975 -1052 122 | pos -1018,-1096,-2052 |
| 2008 | 1004 | south | 52965 | 52725 -2040 -1036 224 | -8 | 111 | walk-off (no damage) | 52780 -2099 -1049 121 | pos -2299,-1093,-2062 |
| 2040 | 1100 | south | 31036 | 30795 -2254 -1038 224 | -8 | 119 | walk-off (no damage) | 30854 -2184 -1045 121 | pos -1969,-1066,-2063 |
| 2040 | 1000 | south | 44235 | 43995 -2119 -1029 224 | -8 | 64 | walk-off (no damage) | 44050 -2133 -1062 121 | pos -2179,-1171,-2062 |
| 2056 | 1002 | south | 5355 | 5115 -1312 -1039 224 | -8 | 91 | walk-off (no damage) | 5170 -1362 -1042 121 | pos -1531,-1050,-2062 |
| 2008 | 1103 | west | 9470 | 9188 -2657 37 224 | 260 | 23 | knockback/damage | 9289 -2723 9 123 | pos -2852,-45,-2062 |
| 2008 | 1002 | west | 87615 | 87375 -2700 -44 224 | -8 | 91 | walk-off (no damage) | 87430 -2713 -92 121 | pos -2759,-255,-2062 |
| 2011 | 1101 | south | 43650 | 43410 -2517 -1040 224 | -4 | 20 | walk-off (no damage) | 43461 -2527 -1044 122 | pos -2562,-1057,-2052 |
| 2028 | 1100 | west | 43950 | 43710 -2691 -60 224 | -8 | 0 | knockback/damage | 43765 -2781 -48 122 | pos -3092,-6,-2058 |
| 2049 | 1102 | west | 2298 | 2055 -2690 -464 224 | 8 | 110 | knockback/damage | 2116 -2757 -464 121 | pos -2958,-464,-2063 |

Seeds with the round held open past 30000 ticks by a void survivor (arm B): 2008, 2011, 2012, 2028, 2040, 2041. Seeds open over 30000 ticks, arm B (15): 2008 2009 2011 2012 2016 2017 2024 2025 2028 2040 2041 2048 2054 2057 2065.

## Hit classes

- empty-held: a bot held an empty-clip weapon for 15 s of sim time while still holding ammo elsewhere. Moved with #620 (A 161, B 51).
- action-stuck: a bot sent movement input but its speed stayed 0 for 3 s. It did not move with #620 (A 27, B 26), so it is not the empty-weapon fix.
- out-of-map: bot position left the map box (z below -2048, |x| or |y| over 8192). A harness threshold. The oracle has no kill plane, bots that leave a lip keep falling alive.
- drowned: a bot died by drowning (A 1, B 0). Row 1.223 is owned by another lane.

## The 9 B seeds open over 30000 ticks with no void survivor (state at tick 100000)

Caution: this classification is from the end state only. No cause claim is made here; a later live trace of seeds 2016, 2017, 2024 and 2065 is reported separately and is not part of this table.

Every alive bot in all 9 holds a knife or an empty primary and pistol (0/0, slot 3 = knife) and is flagged engaged. Cases with ammo left (2017 CT 1100, 2048 CT 1101, 2054 T 1001/1002, 2065 CT 1100) are still the minority of the alive bots. Seed 2016 was traced (WATCH 0 from tick 60000, every 200 ticks): the two living bots stand still on the plateau 1765 u apart (hp 18 and 45, speed 0, knife out, yaw drifting by 1 degree) for the 800 ticks inspected. The other 8 are classified only from the end state, not traced.

| seed | rounds | longest round (ticks) | open tail | alive at end |
|---|---|---|---|---|
| 2009 | 3 | 6934 | 87325 | 2 T (z -64 and 224), 1 CT (224), all 0/0 |
| 2016 | 3 | 9087 | 80632 | 1 T, 1 CT, both on the plateau, 0/0 (traced: both stationary) |
| 2017 | 9 | 9005 | 53353 | 1 T, 2 CT, plateau, T 0/0, CT 1100 mp5 0/30 pistol 12/24. The T bot 1001 that fell in this seed (tick 18906) belongs to an earlier round, so the end state has no void bot |
| 2024 | 2 | 4436 | 92139 | 2 T, 1 CT, plateau, 0/0 |
| 2025 | 10 | 6392 | 52362 | 1 CT, 1 T, plateau, 0/0 |
| 2048 | 1 | 5627 | 94373 | 3 T, 2 CT, plateau, 0/0 except CT 1101 mac10 0/100 pistol 12/24 |
| 2054 | 18 | 6670 | 41439 | 1 CT (224), 2 T (-64), 1 CT (112), reserves left on T 1001, T 1002 and CT 1102; CT 1100 is 0/0 |
| 2057 | 2 | 8879 | 85761 | 2 CT, 1 T, plateau, 0/0 |
| 2065 | 3 | 5407 | 87071 | 2 T, 1 CT, mixed z, CT 1100 mp5 0/60 pistol 12/24 |

Open question for the wedge audit: why a knife-only engaged bot does not close the distance. Not yet traced for the 8 other seeds. Per-round lengths are not in this run (maxRound only), so no round median is scored from it.

## Round lengths: which field matches the oracle

The hunt harness (#671) reports `roundLive` (freeze end to live -> dwell) and `openLive` (the open round's live time). These match the oracle's Round_Start..Round_End live time (the rig ran mp_freezetime 0). `roundTicks` (freeze start to next freeze start = freeze + live + dwell) and `maxRound` do not. Never compare roundTicks or maxRound to oracle round durations. The maxRound figures quoted above for the 67-seed A/B are therefore not oracle-comparable.
