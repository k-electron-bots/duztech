# Oracle round length, 12 bots on aim_duztec

> **ARTIFACT-DERIVED / SUPERSEDED-PENDING-RERUN**: this is a natural-run capture from the old rig, which carried g_flBotCommandInterval = 0.0f (aim spring frozen, bot think every frame; see docs/oracle-f10-view-spring.md and docs/oracle-visible-fire-cause.md, #710). Numbers below are NOT stock-ReGameDLL values until the stock 1.0/30.0 rerun (docs/oracle-stock-rerun.md, in progress) replaces them. Method and raw fixtures stand. Former label VERIFIED means only: measured as logged, under the artifact.

Rig: ReGameDLL source build, 6T+6CT stock bots (Duz1-12, Default profile), 3 runs of 540 s after join (rl-1..3), real time. Files in `fixtures/oracle/round-length/`: `run-N.txt` (server-log round/kill/suicide lines, DUZJ samples every 2 s, DUZDMG lines), `rounds.json`, `survivor-states.txt`, analyzers `rounds.py.txt`, `rsegs.py.txt`.

Round durations (server-log Round_Start to Round_End, 1 s resolution), 13 completed rounds: 174, 130, 172, 57 | 127, 109, 97, 102, 93 | 131, 67, 199, 136 s. Min 57, max 199, median 127. No round exceeds 300 s; every round ended by team elimination (CTs_Win 10, TERRORIST win 3). The first round of each run includes the join phase (rl-1 first round 174 s).

Survivors in the longest rounds (DUZJ, bot state at the time, `survivor-states.txt`): the last 1-3 bots are almost all in Hunt or InvestigateNoise; a few Hide or Idle (Idle while IsAttacking). A single survivor in Hunt for tens of seconds is the common tail (rl-3 round of 199 s: one T alive from game t~232 to 434 in Hunt/InvestigateNoise).

Deaths: of 115 deaths in the 13 rounds, 51 are player kills and 64 are "committed suicide with worldspawn (world)". CORRECTION (earlier text said fall damage): the world deaths are DROWNING. The DUZDMG hook shows DMG_DROWN (type 16384, 5 hp per tick, attacker 0) 1495 times over the 3 runs; the victims die at low hp at z about -220, the floor of the water channel (water surface z -64, see docs/fidelity-coverage.md row 1.106). DMG_FALL (type 32) occurred 74 times, 976 hp in all, and none was fatal. The earlier "503 hp" figure was a parsing error; the right fall total is 976 hp over 74 events.

Caveats: round time is 1 s resolution wall clock from the server log; counts are small (13 rounds); survivor-state list is from the sampled states, not per-frame.

## Clarifications on the death counts (judge question)
- The 64 world deaths include the join-phase first round of each run: 13 of 64 (rl-1 6, rl-2 2, rl-3 5). First rounds start while bots are still joining (Round_Start at +3 s, last bot joined +10 s). Excluding first rounds: 51 world deaths and 36 player kills over 10 rounds, 1162 s of round time: drowning 2.63 per 60 s, kills 1.86 per 60 s, so drowning is 59% of deaths there.
- No suicide line is a round-restart or team-change kill. There are no team-change events in the logs (each bot joins once) and no world death within 2 s after a Round_Start. Five world deaths fall in the last second of a round: each is the last death of the round, which is what ended it (Round_End in the same second), not a restart kill.
- So the 56 percent figure is the all-rounds count; use 59 percent (51 of 87) for non-first rounds. Both are small-sample.
