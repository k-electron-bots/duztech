# Oracle frame-length audit (rig rows vs game time)

Status: audit of every pin/row that converts a rig frame (CSV row) count into sim ticks. Raw data: `packages/sim/test/fixtures/oracle/frame-length-audit/fps.txt` (script `fps.py.txt`, run over every committed `*.out.csv` that has a `time` column; 294 entity series with a game clock (plus the 24 fps accel series)).

## Measured clock (VERIFIED, committed fixtures; a measured fact, not a conversion rule)
- Per-series mean game time per rig row: 10.144 to 10.610 ms over 294 series, mean 10.294 ms. Per-series MEDIAN dt: 10.0 to 10.8 ms, median of medians 10.2 ms. The mean is not steady state: a few series have a dt_max far above 10 ms (weapons-pair-m3 159.9 ms, cadence/duckwalk-10 27.0 ms, melee-stab-linepath/stab-d24-p30 22.3 ms; 5 series above 20 ms). Per-row dt min about 9.9 ms. One outlier series, `accel.out.csv` (24 fps, mean 41.6 ms, median 41.3), a different capture mode.
- Physics steps are a fixed 10 ms per row (input `msec` column = 10; free-fall vz changes by -8.0 per row = 800 u/s^2 x 0.01). The game clock (`gpGlobals->time`) runs about 2.9 % faster than the physics step on average (about 10.2 to 10.3 ms per row).
- No correction is applied for this unless a bar depends on better than 5 %.

## Driver classes (conversion rule per class)
- (a) Physics rows: movement and pm timers, including PM_Duck, which counts cmd msec. Rows x 1.
- (b) Frametime countdown timers: weapon nextattack / idle, player m_flNextAttack. Counted down by frametime per frame, so rows x 1 (player.cpp:5496-5510; weapons.cpp:1001, :1038, :1073).
- (c) `gpGlobals->time` comparisons: nextthink, drown air_finished / pain_finished, kill delay, round and freeze timers, m_flRemoveTime. Game seconds x 100.

## Table
Verdicts: game-time verified (conversion follows the driver class), frame-length corrected (a row count converted to game time), capture unavailable (open).

| pin / row | capture | class (source) | capture has time? | verdict |
|---|---|---|---|---|
| 1.12 drown first tick (1168 rows) and 97/98-row gaps (group-a-rig-replay-2.test.ts) | Dec-3 real-path rig duzfall drown (NOT in the repo) | (c) air_finished / pain_finished vs gpGlobals->time | not in repo (ledger prose only) | frame-length corrected, VERIFIED for captures with a time column (same rig family: 1168 rows at about 10.28 ms = 12.0 s = source air time; 97/98 rows = 1.00 s); source capture unavailable (open). Sim already corrected: DROWN_FIRST_TICK 1200, gaps 1 s (test lines 78-90). |
| 1.71 "every rig movement capture steps exactly 10 ms per frame" | all movement captures | (a) physics step (msec = 10) | yes | game-time verified for the physics step (vz -8/row). Row text should read "10 ms physics step, game clock about 10.2 to 10.3 ms per row". |
| 1.160 / 1.8 fall ladder "n frames -> fv 8n, drop 0.04 n (n+1)" (63/80/107/146 rows) | usp-fall, group-a teleport ladder | (a) | usp-fall-256/512 yes | game-time verified: row-driven kinematics. |
| 1.207 spawn fall T 23 rows / CT 25 rows; rows 429-452, 442-467, 737-762, 1032-1057 | round-timing/ct-replay-fall.out.csv, ct-fall.trace.txt (t=) | (a) | yes | game-time verified as physics rows (vz -8/row); in game time about 0.24 s and 0.26 s. "100 Hz" wording applies to the physics step only. |
| 1.120 weapon drop first-frame vector, "30 rows after drop" | weapon-drop/*.trace.txt (t=) | (a) for the toss; first-frame vector is frame independent | yes | game-time verified; 30 rows is about 0.31 s of game time (t steps 10.0 to 10.9 ms). |
| 1.121 armoury "20 / 250 frames", stepup f77 vs sim f79 | armoury-pickup, stepup | (a) touch per physics frame | stepup yes | game-time verified. |
| 1.21 / 1.159 AWP cycle 146 rows | weapons-awp-cycle.out.csv | (b) countdown timer | yes | rows correct. Source cycle delay is 1.45 s (wpn_awp.cpp:99-115, :184): 1.45 / 0.01 = 145 decrements + the shot row = 146. The nextattack column steps 0.01 per row (rows 300-302: 1.44, 1.43, 1.42; rows 446-448: 1.44, 1.43, 1.42). Measured shot-to-shot is 1.5098 s of game time; the game clock is not the timer. No re-pin. |
| 1.21 AWP reload +251 rows | weapons-awp-reload.out.csv | (b) | yes | rows correct (countdown timer). |
| 1.17 burst, 1.201 fire intervals, 1.194 gameplay-feel timing, 1.159 AK 10 / M4A1 9 / deagle 23-24 rows | akfire, weapons-intervals, deagle-pairs/odd, glock-*, weapons-burst-* | (b) | yes | rows correct, resolved (countdown timers, weapons.cpp:1001/1038/1073). Resolved by the class rule; no game-time conversion. |
| 1.27 glock reload (305 rows) | glock-reload-* | (b) | yes | rows correct (countdown timer). |
| 1.131 duck FL_DUCKING at 40/42 rows | duckwalk, jumpduck | (a) PM_Duck counts cmd msec | yes | resolved: row-count question, no game-time conversion. |
| 1.10 swim "rig frame 286", 12 trench rows | swim captures | (a) | yes where committed | game-time verified. |
| 1.77 landing effects decay per frame over 40 rows | landing capture | (a) decay per physics frame x frametime | yes | game-time verified. |
| round timing (round-length, roundflow, session, round-timing traces) | traces with t= | (c) round and freeze timers | yes | game-time verified: constants read in game seconds. |
| kill delay 300.0 s (#591), kills/falls/drowning rates (#612), jam/stand, nav | rig captures with game time | (c) m_flRemoveTime, drown, per game second | yes | game-time verified. |
| 1.119/1.147/1.153/1.158 recoil, cone, pellet rows | weapons-* | per shot, frame independent | yes | not frame-length dependent. |
| 1.130 damage velocity modifier "frames 1-10", "62f recovery" | rig 12-03 | (a) | not committed | capture unavailable (open). |
| 1.48 pickups, 1.106 water bullets (Dec-3) | Dec-3 captures | (c) / (a) | not committed | capture unavailable (open). |
| E2 frame-rate independence | replica-side sweep, not oracle | n/a | n/a | not a rig-row conversion. |

## Notes
- Source cites for classes (b) and (c) are the judge's (player.cpp:5496-5510, weapons.cpp:1001/1038/1073, wpn_awp.cpp:99-115, :184); I did not re-read them here.
- Not touched: weapons.ts, the ledger, the sim.
