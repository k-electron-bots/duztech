# Oracle round length, 12 bots on aim_duztec

Rig: ReGameDLL source build, 6T+6CT stock bots (Duz1-12, Default profile), 3 runs of 540 s after join (rl-1..3), real time. Files in `fixtures/oracle/round-length/`: `run-N.txt` (server-log round/kill/suicide lines, DUZJ samples every 2 s, DUZDMG lines), `rounds.json`, `survivor-states.txt`, analyzers `rounds.py.txt`, `rsegs.py.txt`.

Round durations (server-log Round_Start to Round_End, 1 s resolution), 13 completed rounds: 174, 130, 172, 57 | 127, 109, 97, 102, 93 | 131, 67, 199, 136 s. Min 57, max 199, median 127. No round exceeds 300 s; every round ended by team elimination (CTs_Win 10, TERRORIST win 3). The first round of each run includes the join phase (rl-1 first round 174 s).

Survivors in the longest rounds (DUZJ, bot state at the time, `survivor-states.txt`): the last 1-3 bots are almost all in Hunt or InvestigateNoise; a few Hide or Idle (Idle while IsAttacking). A single survivor in Hunt for tens of seconds is the common tail (rl-3 round of 199 s: one T alive from game t~232 to 434 in Hunt/InvestigateNoise).

Deaths: of 115 deaths in the 13 rounds, 51 are player kills and 64 are "committed suicide with worldspawn (world)". The DUZDMG hook shows 74 DMG_FALL (type 32) damage events totalling 503 hp across the 3 runs; world deaths happen at low hp at z -90..-220 (the lower floors below the plateau), e.g. rl-1. So world (fall) deaths are 56 percent of deaths on this map with these bots. The link between each suicide line and a fall hit is by hp trace and time, not by a per-death hook.

Caveats: round time is 1 s resolution wall clock from the server log; counts are small (13 rounds); survivor-state list is from the sampled states, not per-frame.

## Clarifications on the death counts (judge question)
- The 64 world deaths include the join-phase first round of each run: 13 of 64 (rl-1 6, rl-2 2, rl-3 5). First rounds start while bots are still joining (Round_Start at +3 s, last bot joined +10 s). Excluding first rounds: 51 world deaths and 36 player kills over 10 rounds, 1162 s of round time: world 2.63 per 60 s, kills 1.86 per 60 s, so world is 59% of deaths there.
- No suicide line is a round-restart or team-change kill. There are no team-change events in the logs (each bot joins once) and no world death within 2 s after a Round_Start. Five world deaths fall in the last second of a round: each is the last death of the round, which is what ended it (Round_End in the same second), not a restart kill.
- So the 56 percent figure is the all-rounds count; use 59 percent (51 of 87) for non-first rounds. Both are small-sample.
