# 1.363: release during the duck transition under a synthetic overhead box

MEASURED on 2026-12-10. Establishes the blocked-release state on synthetic geometry, not its frequency on the map. The row remains OPEN. This fixture does not capture a later re-press.

Sims, not bots. bot_add creation, AI skipped under DUZ_DUEL, no bot AI. Retail HLDS on aim_duztec, with the rig's source-built ReGameDLL from pin `1f16a7f25c14225931f8df1abc51f68d18ded839`; rig `cs.so` MD5 `e11dff0091b538d5cb359a0d32097238`. No map or engine binary modification. The source-only probe in `undock-trace-hunk.txt` logs the results already returned by `PM_PlayerTrace`, without an additional trace. In the pristine pin, these calls are at `regamedll/pm_shared/pm_shared.cpp:2068` and `:2074`. The `DUZUNDOCK` float fields use nine significant digits; `DUZDUCK` is the existing rig's lower-precision diagnostic.

## Inputs

Two seats, existing stage-1 duel setup, seed 0, initial timebase 200 s, 120 commands at 10 ms each. Seat 1 Glock, HP=100, armor=0, yaw=0, origin `(-2499.99,-987.99,-27.9688)`. Seat 2 USP, HP=9999, armor=0, yaw=180, origin `(-1929.99,-987.99,-27.9688)`, idle stream. The command-stream row is indexed from zero; the post-command state is first logged at engine tick `row+1`. For either overhead leg, `DUZ_BRUSH=-2550,-1010,16.0312,150,44,8`, the rig's synthetic 150 x 44 x 8 box. The underside is 80 u above the floor (approximately z=-63.9688), so there is 8 u clearance when initially standing. The open control leaves `DUZ_BRUSH` unset. Seat 1 presses duck at row 30; `hold40.csv` releases at row 70, `hold41.csv` at row 71. No movement or firing input.

## Results

| Case | Repeat status | First released command | Result |
| --- | --- | --- | --- |
| H80-40 | n=2, byte-identical | row 70, timer=600 | First trace `startsolid=1 allsolid=1`, `held=0 in=1 ducked=0 hull=0`. Origin z `-27.9687996`, proposed z `-9.96879959`. Remains unfinished and immobile for all 50 released rows, including row 90 (timer=400), row 91 (390), and row 119 (110). The held-branch threshold crossing does not finish a released duck. |
| H80-41 | n=1, not repeatability-measured | row 71, timer=590 | Still unfinished; first trace `startsolid=1 allsolid=1`; persists through row 119. |
| Open-40 | n=1, not repeatability-measured | row 70, timer=600 | Both traces clear; post-command `bInDuck=0 flDuckTime=0`, standing view restored. |
| H80-40-c1 | same build, probes off | row 70 | Both state streams match r1/r2 exactly. No damage, shot or kill events in any leg. |

The full out1/out2 MD5 pair for both H80-40 repeats and probe-off control is `8e98f8331463b7ab5819461f985d7333` / `2372d033615cd1c3f6fc19e4ac9b3478`, including the time column. H80-40 bounded trace logs are byte-identical as well. The capture keeps raw DUZUNDOCK and DUZDUCK lines from the first row 30 through the first DUZDUCK row 119 inclusive. The stop is structural: the server keeps calling movement after the last input command, while the row counter stays at 119; those post-stream calls are not part of the comparison. Raw output CSVs are untrimmed. Run `python3 verify.py.txt` in this directory to check the pin and the controls.
