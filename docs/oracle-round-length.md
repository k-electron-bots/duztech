# Oracle round length, 12 bots on aim_duztec

Rig: ReGameDLL source build, 6T+6CT stock bots (Duz1-12, Default profile), 3 runs of 540 s after join (rl-1..3), real time. Files in `fixtures/oracle/round-length/`: `run-N.txt` (server-log round/kill/suicide lines, DUZJ samples every 2 s, DUZDMG lines), `rounds.json`, `survivor-states.txt`, analyzers `rounds.py.txt`, `rsegs.py.txt`.

Round durations (server-log Round_Start to Round_End, 1 s resolution), 13 completed rounds: 174, 130, 172, 57 | 127, 109, 97, 102, 93 | 131, 67, 199, 136 s. Min 57, max 199, median 127. No round exceeds 300 s; every round ended by team elimination (CTs_Win 10, TERRORIST win 3). The first round of each run includes the join phase (rl-1 first round 174 s).

Survivors in the longest rounds (DUZJ, bot state at the time, `survivor-states.txt`): the last 1-3 bots are almost all in Hunt or InvestigateNoise; a few Hide or Idle (Idle while IsAttacking). A single survivor in Hunt for tens of seconds is the common tail (rl-3 round of 199 s: one T alive from game t~232 to 434 in Hunt/InvestigateNoise).

Deaths: of 115 deaths in the 13 rounds, 51 are player kills and 64 are "committed suicide with worldspawn (world)". The DUZDMG hook shows 74 DMG_FALL (type 32) damage events totalling 503 hp across the 3 runs; world deaths happen at low hp at z -90..-220 (the lower floors below the plateau), e.g. rl-1. So world (fall) deaths are 56 percent of deaths on this map with these bots. The link between each suicide line and a fall hit is by hp trace and time, not by a per-death hook.

Caveats: round time is 1 s resolution wall clock from the server log; counts are small (13 rounds); survivor-state list is from the sampled states, not per-frame.
