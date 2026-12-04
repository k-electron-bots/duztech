# ReGameDLL differential rig (recipe only)

Purpose: run the public, source-built ReGameDLL_CS as a reference oracle and compare per-tick output with our sim.
No retail files, no tokens, no decompilation of retail binaries live in this folder.

Pieces:
- `01-toolchain.sh`: no-root 32-bit gcc (extracts Ubuntu jammy lib32 debs into ~/m32).
- steamcmd: anonymous `app_update 90` (free HLDS). 32-bit steamcmd needs the i386 libcurl chain extracted into ~/m32 and `libcurl.so` linked beside it. steamcmd exits with code 42 after a self-update, so loop on 42. Call it through the extracted loader: `~/m32/lib32/ld-linux.so.2 --library-path <libs> linux32/steamcmd +force_install_dir ~/rig/hlds +login anonymous +app_set_config 90 mod cstrike +app_update 90 validate +quit`. `pip install patchelf` and `patchelf --set-interpreter ~/m32/lib32/ld-linux.so.2 hlds_linux` for the server binary.
- `02-build-regamedll.sh`: clean build of github.com/rehlds/ReGameDLL_CS (cmake defines REGAMEDLL_FIXES and REGAMEDLL_ADD), applies `duz-replay-hook.patch`, copy `b/regamedll/cs.so` over `cstrike/dlls/cs.so`.
- `BotProfile.db`: minimal profile db (retail HLDS ships none). Do NOT leave an empty BotPackList.db next to it; an empty pack list loads zero profiles.
- Hook: with env `DUZ_IN` set, each bot command reads one CSV row `forward,side,up,buttons,pitch,yaw,msec` and after the engine move writes `row,time,origin,velocity,angles,health,armor,flags,msec` to `DUZ_OUT`. `DUZ_T0` delays replay until game time T0. Replay only runs while the bot is alive and on the ground.
- Run: `LD_LIBRARY_PATH=$PWD:<libs> ./hlds_linux -game cstrike +maxplayers 8 +sv_lan 1 +mp_freezetime 0 +map <map> -norestart -nomaster -console`, then type `bot_add_t` on stdin after the map loads (bot_enable defaults to 1 in the patched build).

Open problems (state at creation): game time advances about 0.26 s per bot command on the 1-core sandbox, so the trace is not yet one row per 10 ms tick; `host_framerate 0.01` did not fix it (bot join became unreliable). aim_duztec.bsp is not recoverable from the repo.
