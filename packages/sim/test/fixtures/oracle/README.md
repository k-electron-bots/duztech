# Oracle traces

Recorded outputs of a source-built ReGameDLL_CS (master, 5.30.0.1-dev, REGAMEDLL_FIXES + REGAMEDLL_ADD)
running on the retail HLDS engine (app 90), driven by scripted usercmds. CI does not need the rig; these
files are the expected values for `../../oracle-differential.test.ts`.

- `<name>.in.csv`: one usercmd per server frame, `forward,side,up,buttons,pitch,yaw,msec` (msec 10).
- `<name>.out.csv`: the oracle's state after each move,
  `row,time,ox,oy,oz,vx,vy,vz,pitch,yaw,health,armor,flags,msec`. Origin is the hull centre.

Scenarios: `akfire` (AK-47 held fire standing, then release: accuracy ladder, shots-fired decay, accuracy reset, punch), `kick` (AK-47 fire phases stand / moving / ducked / airborne for the KickBack stance branches; needs DUZ_GIVE=weapon_ak47 and bot_stop 1), `accel` (forward from rest), `jumpduck` (jump, land, duck, unduck, jump+duck), `duckwalk`
(crouched walk, then unduck), `decel` (friction stop, then accelerate), `freeze` (bot respawned inside a
6 s freeze: forward blocked, jump and duck work; needs sv_restartround, bot_kill so the bot respawns in
the freeze, and DUZ_T0 to latch after the respawn), `airstrafe` (jump with strafe and
yaw turn; the oracle lands on a 32-unit ledge at row 100, so only rows 0-99 are compared).

How they were made: the rig recipe is in PR #237 (build ReGameDLL on the stock HLDS, private replay hook in
the bot command path reads DUZ_IN and writes DUZ_OUT, one usercmd per server frame). Run the server with
`+clockwindow 1000`: the engine's command-time check otherwise ignores a bot's commands for about 0.5 s
after the bot runs ahead of wall clock, which freezes movement mid-trace. Game time per row varies by
trace (about 10.4 ms to 41.7 ms between rows); movement uses the msec field, so it does not matter here.
Timer scenarios (freeze time, fire cadence) will need the per-row `time` column.

Not covered: damage and fall damage yet.
