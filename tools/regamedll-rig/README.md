# ReGameDLL differential rig (recipe only)

Purpose: run the public, source-built ReGameDLL_CS as a reference oracle and compare per-tick output with our sim.
No retail files, no tokens, no decompilation of retail binaries live in this folder.

Pieces:
- `01-toolchain.sh`: no-root 32-bit gcc (extracts Ubuntu jammy lib32 debs into ~/m32).
- steamcmd: anonymous `app_update 90` (free HLDS). 32-bit steamcmd needs the i386 libcurl chain extracted into ~/m32 and `libcurl.so` linked beside it. steamcmd exits with code 42 after a self-update, so loop on 42. Call it through the extracted loader: `~/m32/lib32/ld-linux.so.2 --library-path <libs> linux32/steamcmd +force_install_dir ~/rig/hlds +login anonymous +app_set_config 90 mod cstrike +app_update 90 validate +quit`. `pip install patchelf` and `patchelf --set-interpreter ~/m32/lib32/ld-linux.so.2 hlds_linux` for the server binary.
- `02-build-regamedll.sh`: clean build of github.com/rehlds/ReGameDLL_CS (cmake defines REGAMEDLL_FIXES and REGAMEDLL_ADD), applies `duz-replay-hook.patch`, copy `b/regamedll/cs.so` over `cstrike/dlls/cs.so`.
- `BotProfile.db`: minimal profile db (retail HLDS ships none). Do NOT leave an empty BotPackList.db next to it; an empty pack list loads zero profiles.

Hook (`duz-replay-hook.patch`): with env `DUZ_IN` set, each server frame the replay bot reads one CSV row
`forward,side,up,buttons,pitch,yaw,msec` and after the engine move writes one row to `DUZ_OUT`:
`row,ent,time,ox,oy,oz,vx,vy,vz,pitch,yaw,health,armor,flags,msec,acc,shots,clip,punchx,punchy,wid,nextattack,btn,canshoot,nextatk_plr`.
Details that matter:
- Only entity index 1 (the first bot added) replays; other bots get ResetCommand. Both bots otherwise share the hook statics.
- The latch starts replay at the first ground contact at or after `DUZ_T0` (game seconds, default 0); airborne rows are replayed, not skipped.
- A frame whose game time did not advance is skipped (no input consumed).
- Bot quota maintenance returns early when `DUZ_IN` is set, and `g_flBotCommandInterval` is 0 so the bot commands every server frame.
- `DUZ_GIVE=weapon_ak47` strips the bot's items on the first replay row and gives knife + the named weapon + 3x `ammo_762nato`, then selects it. Without ammo the bot AI would swap to the knife (HasAnyAmmo fails); weapon runs also want `bot_stop 1` so the AI stops re-equipping.

Run: `LD_LIBRARY_PATH=$PWD:<libs> ./hlds_linux -game cstrike +maxplayers 8 +sv_lan 1 +mp_freezetime 0 +clockwindow 1000 +map <map> -norestart -nomaster -console`, then type `bot_add_t` on stdin after the map loads (bot_enable defaults to 1 in the patched build).
- `+clockwindow 1000` is required: the engine's command-time check (SV_CheckCmdTimes, default clockwindow 0.5) otherwise ignores a bot's commands for ~0.5 s once the bot runs ahead of wall clock, freezing movement mid-trace.
- `host_framerate` is a no-op on dedicated servers; do not use it. Game time advances ~10.3 ms per frame on the 1-core sandbox (one input row per server frame); weapon timers decrement exactly 0.01 s per frame, so per-frame comparisons are unaffected, but wall-clock-derived timings must use the trace's per-row `time` column.

Freeze-period measurements: freeze only exists after a round RESTART with players present (a fresh map starts its round with no players), and the freeze clamp (maxspeed 1 via ResetMaxSpeed, no FL_FROZEN) only applies to players who spawn during the freeze. Recipe: `bot_add_t`, `bot_stop 1`, `bot_add_ct`, `bot_kill`, `sv_restartround 1`, with `DUZ_T0` set past the restart so the latch starts at the in-freeze respawn. Start `hlds` with `+mp_freezetime 6`.

Fixtures produced with this rig and the scenario results live in packages/sim/test/fixtures/oracle (README there).
