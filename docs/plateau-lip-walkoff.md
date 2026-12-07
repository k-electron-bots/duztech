# Walk-off at the plateau lips (rig probe, aim_duztec)

Label: VERIFIED (measurement, committed fixture); "alive" rests on hp 100 and the log, see the caveat below.
Rig command (runlip.sh): `env DUZ_TRACE=1 DUZ_GIVE='weapon_usp,' DUZ_SETPOS=X,Y,Z DUZ_BOTSTOP=1 ~/rig/run.sh NAME.in.csv NAME.out.csv aim_duztec 40`; west `runlip.sh lip-west-walk -2657 37 262 180 100 1500`, east `runlip.sh lip-east-walk -900 -60 262 0 100 1500`.
Build: ReGameDLL source commit 1f16a7f25c14225931f8df1abc51f68d18ded839 plus the uncommitted rig-only env hooks (DUZ_* in animating.cpp, bot/, bot.cpp), FIXES+ADD+API defined; cs.so md5 5b6bedb3988e960157b385bd03d8b1ca; aim_duztec.bsp md5 d7acceed15d31d80285eb400c5ebc435.


Judge-requested probe: does the oracle kill, clamp or remove a full-health bot that walks off the z=224 plateau into the void? Fixtures: `packages/sim/test/fixtures/oracle/plateau-lip/lip-{west,east}-walk.{in,out}.csv`, `.log.txt`, script `runlip.sh`. Rig: ReGameDLL source build on retail HLDS, map aim_duztec (real BSP), one bot (Duz), 1500 rows (about 14.4 s past the lip), weapon USP (DUZ_GIVE weapon_usp, default loadout wid 17 clip 20, no weapon change).

Setup (VERIFIED, from the fixtures): bot placed with DUZ_SETPOS on the plateau (origin z 262, settles to 260.03 = feet 224 + 36, flags 8712 grounded), then a constant usercmd: forward 100 (u/s command), yaw 180 (west) or 0 (east), pitch 0, msec 10. No attacker, no damage, no knockback. West start (-2657, 37), east start (-900, -60).

East lip note: the east start (-900,-60) is within about 28 u of the lip (last grounded x -880.0), and the bot's horizontal speed stays at 5 u/s from row 50 to leaving at row 217 (so it creeps outward, 217 rows to cover 20 u). The probable cause is edge friction (ledge within the 16 u probe; ledger row 1.7), not measured separately. The east case therefore leaves at about 5 u/s outward, not 100 u/s; the fall result is the same. An extra run started at x=-1000, y=-60 was NOT on the plateau (it landed on the pit floor at z -27.97 with 65 hp from fall damage), discarded and not committed.

## Results (per-row, committed out.csv)
| | west lip | east lip |
|---|---|---|
| start origin (x,y,z) | -2657.1, 37, 260.03 | -900, -60, 260.03 |
| horizontal speed | vx -100.0 reached at row 50; at leaving vx -69 to -82 | vx ramps to 35 by row 20, then collapses to 5.0 u/s (max vx 40) |
| last grounded row, ox | row 70, x -2703.57 | row 216, x -880.00 |
| first airborne row (vz < 0, flags 8200) | row 71 | row 217 |
| z at +100 rows after leaving | -143.97, vz -804 | -143.97, vz -804 |
| z at +280 rows after leaving | -2849.97, vz -2000 | -2849.97, vz -2000 |
| z at +400 rows | -5249.97 | -5249.97 |
| first row with z < -4096 | row 414 (t 22.759) | row 560 (t 24.942) |
| minimum z reached (end, row 1499) | -25809.97 | -22889.97 |
| health | 100 on every row (min 100, max 100) | 100 on every row |
| flags | 8712 grounded, then 8200 airborne (8216 transient) | same |

- Free-fall: vz steps -8 per row (800 u/s^2 x 0.01), reaches terminal -2000 u/s about 250 rows after leaving, then z falls linearly 20 u per row. No clamp at -4096 or anywhere (continues to -25810 and -22890), no health change, no damage event, no teleport.
- Server log (`.log.txt`): only DUZINV/DUZFOV, Round_Draw, Round_End (a lone bot) and "Dropped Duz from server" at the end (the rig script's teardown). No kill, no suicide, no entity removal, no round restart.
- Alive: health 100 and the bot keeps responding to the per-row replay (z changes continuously to the last row); there is no deadflag column in the CSV, so "alive" rests on health and the log having no death/kill line (logs-only [R]).

## Sim comparison note
The judge's sim figure (z about -2060 about 280 ticks after leaving) differs from this capture: measured z at +280 rows is -2849.97 (physics rows of 10 ms). Row count is a physics-step count, the game clock differs by about 2.9 % (docs/oracle-frame-length-audit.md), which does not account for 790 u. Free-fall here is -8 per row to terminal -2000; the sim should be compared on the same row basis. Behavior verdict: alive, hp unchanged, no clamp, no kill, no removal past z -4096 matches the sim; the z value at +280 does not.

## Limits
- Two lips, one bot, 14 s. Not tested: round end or restart past -4096 (an earlier fixture, lip-void-west-restart, shows a forced restart respawns the fallen bot normally from z -5780), longer than 24 s of fall (earlier fixture lip-void-west reaches z -45200 with no kill), humans/other bots.
