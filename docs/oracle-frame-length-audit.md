# Oracle frame-length audit (rig rows vs game time)

Status: audit of every pin/row that converts a rig frame (CSV row) count into sim ticks. Raw data: `packages/sim/test/fixtures/oracle/frame-length-audit/fps.txt` (script `fps.py.txt`, run over every committed `*.out.csv` that has a `time` column; 295 entity series).

## Measured clock (VERIFIED, committed fixtures)
- Mean game time per rig row: 10.144 to 10.610 ms over 294 series (mean 10.294 ms, about 97.1 rows/s). Per-row dt min about 9.9 ms, max 11 to 13 ms. One outlier, `accel.out.csv` (24 fps, 41.6 ms, a different capture mode).
- Physics steps are a fixed 10 ms per row (input `msec` column = 10; free-fall vz changes by -8.0 per row = 800 u/s^2 x 0.01). So the oracle game clock runs about 2.9 % faster than the physics step (about 10.28 ms of `gpGlobals->time` per 10 ms physics row).
- Consequence: movement measured per row is a 10 ms physics step (rig-measured movement per game second may read about 2.7 to 2.9 % low). Time-driven events (drown dmgtime, weapon nextattack, deploy, think timers, kill delay, round timers) are in game time: convert game seconds x 100 for sim ticks, not rows.
- Rule used below. Driver "rows": physics, rows x 1 is correct. Driver "time": game seconds x 100. No correction is applied for the 2.9 % unless a bar depends on better than 5 %.

## Table
Verdicts: game-time verified (capture has `time`/`t=`, converted in game time), frame-length corrected (row count converted to game time, corrected ticks given), capture unavailable (open).

| pin / row | capture | driver | capture has time? | verdict |
|---|---|---|---|---|
| 1.12 drown first tick (1168 rows) and 97/98-row gaps (group-a-rig-replay-2.test.ts) | Dec-3 real-path rig duzfall drown (NOT in the repo) | time | not in repo (ledger prose only) | frame-length corrected, VERIFIED for captures with a time column (same rig family: 10.28 ms per row, 1168 rows = 12.0 s = source air time; 97/98 rows = 1.00 s = source gap); source capture unavailable (open). Sim already corrected: DROWN_FIRST_TICK 1200, gaps 1 s (test lines 78-90). |
| 1.71 tick rate "every rig movement capture steps exactly 10 ms per frame" | all movement captures | rows (physics) | yes | game-time verified for the physics step (vz -8/row); the game clock is 10.294 ms mean per row. Row text should read "10 ms physics step, ~10.29 ms game clock". |
| 1.160 / 1.8 fall ladder "n frames -> fv 8n, drop 0.04 n (n+1)" (63/80/107/146 rows) | usp-fall, group-a teleport ladder | rows (physics) | usp-fall-256/512 yes | game-time verified: row-driven kinematics, 10 ms step is correct. |
| 1.207 spawn fall T 23 rows / CT 25 rows | round-timing/ct-replay-fall.out.csv, ct-fall.trace.txt (t=) | rows (physics) | yes | game-time verified as physics rows (vz -8/row, 23 and 25 rows); in game time about 0.24 s and 0.26 s (t advances 10.2 ms per row). Sim fall by ticks is correct. |
| 1.207 "rows 429-452 at 100 Hz", "442-467, 737-762, 1032-1057" | same | rows | yes | game-time verified (physics rows); "100 Hz" wording is physics only, game clock ~97 rows/s. |
| 1.120 weapon drop "first-frame drop vector", "30 rows after drop" | weapon-drop/*.trace.txt (t=) | rows (first frame) / time | yes | game-time verified: first-frame vector is frame-independent; "30 rows" = about 0.31 s game time (t steps 10.0 to 10.9 ms). |
| 1.121 armoury "20 frames", "250 frames", "stepup f77 vs sim f79" | armoury-pickup, stepup | rows (trigger touch, physics) | stepup yes | game-time verified (touch is per-frame physics). |
| 1.21 / 1.159 AWP bolt 146 rows | weapons-awp-cycle.out.csv | time | yes | frame-length corrected: shot to shot 146 rows = 1.5098 s game time (source bolt 1.5 s) = about 150 ticks, not 146. Ledger/sim tick count needs re-pin (derived, from the `time` column). |
| 1.21 AWP reload +251 rows, shot to clip-up 411 rows | weapons-awp-reload.out.csv | time | yes | frame-length corrected: 411 rows = 4.247 s game time (about 425 ticks). Phase split not done (open). |
| 1.159 / 1.201 / 1.194 AK 10 rows, M4A1 9 rows, deagle 23/24 rows, fire-interval counts | akfire, weapons-intervals, deagle-pairs/odd | time | yes (akfire mean 10.28 ms) | open for sub-row counts: intervals of 0.098 s are 9.5 game rows. Counts are pinned in rows by attack-edge grids (1.17, 1.201). Rows are the capture-granular observation; the nextattack column (time-based) is the game-time evidence. Verdict: game-time verified only where the CSV nextattack/time columns were used; rest "needs game-time recheck" (open, not yet recomputed). |
| 1.17 burst 15-row cycle, odd-frame attack grid | glock-acc/ladder, weapons-burst-* | time | yes | open: same as above (cycle of 0.05 s steps pinned by row counts). |
| 1.27 reload completed f916 = 305 rows | glock-reload-* | time | yes | frame-length corrected needed: 305 rows x 10.3 ms = about 3.14 s game time (derived). Recheck against the source reload time. |
| 1.131 duck FL_DUCKING at 40/42 rows, 0.42 s | duckwalk, jumpduck | rows (PM_Duck, physics) vs time (duck time) | yes | open: "40 versus 42 rows" difference is within the 2.9 % clock difference (42 rows = 0.43 s game). |
| 1.10 swim "rig frame 286", 12 trench rows | swim captures | rows (physics) | yes where committed | game-time verified (physics step). |
| 1.77 landing effects decay per frame over 40 rows | landing capture | rows (physics, frametime-scaled) | yes | game-time verified (decay is per physics frame x frametime). |
| 1.130 damage velocity modifier "frames 1-10", "62f recovery" | rig 12-03 | rows (physics) | not committed | capture unavailable (open); row-driven so the 10 ms step applies. |
| 1.48 pickups, 1.106 water bullets (Dec-3) | Dec-3 captures | time / rows | not committed | capture unavailable (open). |
| round timing (1.217-ish, round-length, roundflow, session) | round-timing/*.trace.txt (t=), roundflow, session | time | yes | game-time verified: round and delay constants are read in game seconds (t= column). |
| kill delay 300.0 s (#591), nav, jam/stand, kills/falls/drowning (#612) | rig captures with game time | time | yes | game-time verified (all in game seconds; #612 rates are per game second). |
| 1.119/1.147/1.153/1.158 recoil/cone/pellet rows | weapons-* | rows per shot (frame independent) | yes | not frame-length dependent. |
| E2 frame-rate independence | replica-side sweep (not oracle) | n/a | n/a | not a rig-row conversion. |

## Notes and limits
- Rows marked "open" were not rechecked row by row against the sim; they are listed with the evidence (column present, derived game time) and need a pin-level recompute when a bar depends on better than 5 %.
- Derived values (150 AWP ticks, 425 reload ticks, 3.14 s glock reload) come from the committed `time` column and the ledger row counts; they are not yet compared with sim output. The judge or implementer owns any sim change.
- Not touched: weapons.ts, the ledger.
