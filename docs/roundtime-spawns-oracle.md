# Round time expiry and spawn selection, oracle measurement

Rig as in docs/round-timing-oracle.md (2 bots, freezetime 0, aim_duztec). Fixtures in packages/sim/test/fixtures/oracle/round-timing/ : run-rounds.sh, run-spawns.sh, spawn-order.trace.txt.

## Round time expiry (no timelimit draw on this map)

With mp_roundtime 0.2 (12 s; no clamp under REGAMEDLL_ADD) the only round-time event in the rig was at game t=35.1343, 12.02 s after Round_Start (rstart 23.115): nothing ended. term stayed 0, win stayed 0, no Round_End, and m_fRoundStartTime was pushed to t+60 (95.134). The bots kept playing to the end of the run (t=81.6). The Round_Draw line at the end of that trace is the server shutting down, not a timer.

Source: multiplay_gamerules.cpp:3027-3112 CheckRoundTimeExpired. On a map with no bomb target, hostage, escape or VIP zone it reaches only the `else if (roundover.value)` branch; mp_roundover defaults to 0 (game.cpp:128), so no OnRoundEnd runs, and line 3111 sets m_fRoundStartTime = time + 60. So on aim_duztec with default cvars a round ends only by team elimination (docs/round-timing-oracle.md); the clock never produces a draw. With the default mp_roundtime this expiry point is start + roundtime, not measured here (only 0.2 was run), and the next expiry is 60 s after the push plus the remaining time per GetRoundRemainingTime.

## Spawn selection

12 forced restarts (sv_restartround 1, one per 3 s), logged origin at each Round_Start. T (ent1) spawns came from x -1152..-1024, y -896..-512 at z=-3; CT (ent2) from x -2368..-2224, y -864..-416 at z=1. Positions differ every round (12 rounds: all T origins distinct except none repeated; all CT origins distinct). Sequence is in spawn-order.trace.txt. Teams spawn in their own region, one spawn per player per round, and the choice is not constant or a fixed cycle over these 12 rounds; whether it is random or a rotation of the spawn list was not determined (one run, no seed control). Source for selection: EntSelectSpawnPoint in the gamerules (not yet cited here).
