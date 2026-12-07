# Water climb-out at the channel bank (rig, aim_duztec)

Label: VERIFIED (measurement, committed fixtures); generalizations marked INFERRED; source reads marked [S]. Rig: ReGameDLL 1f16a7f25c14225931f8df1abc51f68d18ded839 + rig-only hooks (this probe adds the DUZ_WATER hook, `duz-water-hook.txt`; cs.so md5 cea1a75aaf4c96545637aadcffd94baf), map aim_duztec (aim_duztec.bsp md5 d7acceed15d31d80285eb400c5ebc435), one bot, USP default loadout, 400 rows per episode. Scripts: `runwater.sh`, `water-all.sh`; `water_probe.py.txt` reads hull-0 point contents from the BSP (-3 = water).

Setup: bot teleported (DUZ_SETPOS) to (-1792, -700, -150) in the channel (water x -1908..-1668, y -1016..56, surface z -64; (-1792,-500) is solid in hull 1, so y -700 was used), then a constant usercmd: forward 250, yaw 0 (east, toward the bank wall at x -1664, hull stops at x -1680.03), msec 10. Files `water-bank-*.{in,out}.csv` (per row: origin, velocity, flags, buttons, pitch) plus `water-bank-*.water.txt` (DUZW lines: per frame waterlevel `wl`, watertype, flags, `wjt` = pev->teleport_time (waterjump timer, ms), origin, velocity, view angles, movetype, button, oldbuttons; the log starts at server boot, join to out.csv by `time`).

## Four episodes (rows from out.csv)
| episode | input | wl 3 to 2 | waterjump starts (FL_WATERJUMP 2048 set, flags 8216 -> 10264) | wl 0, flags 8200 | grounded 8712 |
|---|---|---|---|---|---|
| bank-pitch20 | pitch -20, no jump | row 110 (z -80.6) | row 111, x -1680.03, z -78.46, vz 216.0, wjt 2000 | row 134-135 (z -28.8 to -26.6) | row 189, x -1663.88, z -27.97 |
| bank-jump | pitch 0, jump held (btn 2) | row 71 (z -80.9) | row 72, x -1684.45, vz 216.0 (jump-up vz 96 before) | row 96-97 | row 152, x -1652.03 |
| bank-pitch45 | pitch -45, no jump | row 62 (z -80.9); wl 1 row 74 (z -63.9, vz 141.4); sinks back to wl 2 row 110 (vz -142.6) | row 119, x -1680.03, z -69.92, vz 216.0 | row 138-139 | row 193, x -1663.88 |
| bank-pitch0flat | pitch 0, no jump, forward only | never (wl 3 throughout) | never arms | never | never (400 rows) |

bank-pitch0flat: the bot swims level, reaches the wall at row 70 (x -1680.03, z -150.0) and stays there, wl 3, vz 0, for all 400 rows. No climb-out.

## Which input carries the bot out
- When the bot climbs out, the carry-out is always the WATERJUMP flag (FL_WATERJUMP, flags +2048, `wjt` countdown from 2000 ms), armed when the bot is at waterlevel 2 against the bank wall: vx 0 (50 in the jump episode), vz held at 216.0 for the whole waterjump (about 24 rows, wl 2 -> 1 -> 0), then normal gravity and a 30 to 50 u/s drift to the ground. This matches ledger row 1.11.
- INFERRED (was stated as shown before judge review): a jump press is not required when the swim already carries the bot up to waterlevel 2 (pitch -20 and -45 climb out with no jump button). Measured episodes only cover up-pitch swims and jump-held.
- The pitch-0 forward-only episode does NOT climb out: from z -150 the bot stays at wl 3 (PM_CheckWaterJump only runs at waterlevel exactly 2 [S], pm_shared.cpp:3304-3307), so the waterjump never arms. Reaching wl 2 needs an upward velocity component (up-pitch swim or the jump impulse).
- Pitch 45 up reaches wl 1 (z -63.9) before the wall and sinks back to wl 2 (the swim surface bob); the waterjump armed on the next wall contact (row 119) at wl 2.
- Stuck state: not loggable in these hooks; no stuck event was seen (vx 0 for the waterjump rows is the wall push, not a stuck).

## vz 216.0 vs source 225 [S + VERIFIED]
- PM_CheckWaterJump sets `pmove->velocity[2] = 225.0f` when arming (pm_shared.cpp:2896). On that same frame the movement loop continues into PM_WaterMove (the waterjump branch is only entered on the next frame, pm_shared.cpp:3291-3299), whose water friction scales the whole velocity by `1 - friction * pmove->friction * frametime` = 1 - 4*1*0.01 = 0.96 (pm_shared.cpp:1427): 225 * 0.96 = 216.0. The DUZW hook logs after the frame, so the first logged vz is 216.0.
- It then holds constant at 216.0 during FL_WATERJUMP because PM_WaterJump rewrites only the horizontal velocity from movedir and leaves vz untouched (pm_shared.cpp:2399-2400), and PM_FixupGravityVelocity returns early while waterjumptime is set (pm_shared.cpp:632-633). Gravity resumes after the timer clears at wl 0.

Limits: one bank (east wall, y -700; the wall brush face is x -1664, the hull stops at x -1680.03), four input sets from one start point, one bot; no waterjump without forward input tested; the waterjump needed no jump press only in the two up-pitch episodes. Result rests on committed per-frame logs; z at wl transitions is the hull centre.
