# Round time expiry and spawn selection, oracle measurement

Rig as in docs/round-timing-oracle.md (2 bots, freezetime 0, aim_duztec). Fixtures in packages/sim/test/fixtures/oracle/round-timing/ : run-rounds.sh, run-spawns.sh, spawn-order.trace.txt.

## Round time expiry (no timelimit draw on this map)

With mp_roundtime 0.2 (12 s; no clamp under REGAMEDLL_ADD) the only round-time event in the rig was at game t=35.1343, 12.02 s after Round_Start (rstart 23.115): nothing ended. term stayed 0, win stayed 0, no Round_End, and m_fRoundStartTime was pushed to t+60 (95.134). The bots kept playing to the end of the run (t=81.6). The Round_Draw line at the end of that trace is the server shutting down, not a timer.

Source: multiplay_gamerules.cpp:3027-3112 CheckRoundTimeExpired. On a map with no bomb target, hostage, escape or VIP zone it reaches only the `else if (roundover.value)` branch; mp_roundover defaults to 0 (game.cpp:128), so no OnRoundEnd runs, and line 3111 sets m_fRoundStartTime = time + 60. So on aim_duztec with default cvars a round ends only by team elimination (docs/round-timing-oracle.md); the clock never produces a draw. With the default mp_roundtime this expiry point is start + roundtime, not measured here (only 0.2 was run), and the next expiry is 60 s after the push plus the remaining time per GetRoundRemainingTime.

## Spawn selection

12 forced restarts (sv_restartround 1, one per 3 s), logged origin at each Round_Start. T (ent1) spawns: x -1152..-1024, y -896..-512 at origin z=-3; CT (ent2): x -2368..-2224, y -864..-416 at z=1. All 12 distinct per team, in team-specific regions. Sequence: spawn-order.trace.txt.

It is a rotation, not random. Per the judge: oracle T origins match sim T spawn list entries 1..12 consecutively, CT entries 0..11 consecutively. Source: forward do/while walk in entity order from the team's last spot, skipping invalid spots (player.cpp:5560-5605, g_pLastTerroristSpawn / g_pLastCTSpawn at :5629-5631); sim spawn() game.ts:463-497 matches.

## Spawn height: the player spawns above the floor and falls

Origin is the hull centre (feet = origin - 36). player.cpp:6231 sets `pev->origin = spawnSpot->v.origin + Vector(0, 0, 1)`; the map's T spawns sit about 25 u above the standing floor (CT about 29 u). Measured (oracle/plateau-lip restart fixture, lip-void-west-restart.out.csv, rows 429-452, 100 Hz): respawn at origin z=-3.04 (feet -39), flags 8200 (airborne), vz -8 at the first row growing -8 per row, z -4.0 at row 433, -7.0 at 438, -12.0 at 443, -19.0 at 448, lands at row 452 (t=21.343) at z=-27.9688 (feet -63.97), flags 8712 (on ground), vz 0. So the oracle player is airborne for 24 frames (0.24 s) after every respawn (T; CT falls from z=1, longer), while the sim spawn list z is -63.97 feet, i.e. the sim spawns already on the floor with no fall. Player-visible difference: 0.24 s of falling, no damage (health 100 at landing).

### Sim status (row 1.207)

The sim now respawns the player at the spawn entity origin + (0,0,1) (hull centre) and lets it fall (GameMap.spawnAir, Game.spawn). packages/sim/test/spawn-fall.test.ts replays lip-void-west-restart rows 429-452 per frame (origin z and vz, landing row 452 at z -27.9688). The CT fall is measured too (round-timing/ct-replay-fall, 25 rows from z 0.96) and pinned per frame in spawn-fall.test.ts. The spawn-validity sphere still uses the floor-dropped point (source: the entity origin, about 25u higher): named follow-up.
## CT respawn fall (rig artifact caveat)

Fixture: packages/sim/test/fixtures/oracle/round-timing/ct-fall.trace.txt (DUZ_CTFALL, per-frame ent2 / ent1 origin z, vz, flags for 0.6 s after each of 4 restarts). CT spawn origin z=1.0000 (every round), airborne (fl=8200). The ent2 (stopped CT bot) fall is NOT usable for the frame count: its vz steps -24 per row (-8, -24, -48...) and it lands within d=0.06 to 0.08 s (row 7 in round 1), i.e. its movement runs with about 3x the 10 ms command time the replay bot uses; this is a rig artifact of the non-replay bot, not game behavior. The replay-bot (ent1, 10 ms commands) T fall from z=-3 is the clean one: vz -8 per row, lands at d=0.29 s (row ~29 here; 24 rows from the earlier restart fixture) at z=-27.9688. For a 10 ms player a CT fall from z=1 to -27.9688 (28.97 u) follows the same -8 per row series: by the same recurrence (z -= |vz|*0.01 each row after vz -= 8) it lands after about 26-27 rows; this CT frame count is derived, not measured. To measure it cleanly the CT would have to be the replay bot.

## CT respawn fall, measured on the replay bot

Fixture: packages/sim/test/fixtures/oracle/round-timing/ct-replay-fall.{in,out}.csv, run-ctreplay.sh. The CT bot is added first so it is ent 1 (the 10 ms replay bot, zero input); the T bot is ent 2. Three forced restarts (sv_restartround 1, 3 s apart). Per-frame ent 1 origin z and vz in the out csv, columns oz, vz.

Each respawn: first row z=0.9600 (spawn z 1.0000 after the first frame), vz -8, flags 8200; vz steps -8 per row (0.96, 0.84, 0.64, 0.36, -0.00, -0.44, ... -18.36 at row 463 with vz -176; -24.0 vz -200 at the row before landing); landing row is 25 rows after the first airborne row (rows 442 to 467, 737 to 762, 1032 to 1057: identical every time), z=-27.9688, vz 0, flags 8712. Time 0.258 s from first row to landing (t 23.1246 to 23.3830). The measured count (25 rows) is lower than the derived 26-27: the derived estimate scaled the T count and was wrong; the measured series is the pin, not the estimate. For comparison the T fall from z=-3.04 lands 23 rows after its first row (rows 429 to 452, lip-void-west-restart).
