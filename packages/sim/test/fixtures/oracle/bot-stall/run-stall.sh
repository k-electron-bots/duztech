#!/bin/bash
# usage: run-stall.sh LOG [map] [game_seconds_after_join]: 6 T + 6 CT stock ReGameDLL bots (no replay), per-frame positions via DUZ_STALL
cd ~/rig/hlds; . ~/rig/env.sh; export LD_LIBRARY_PATH=$PWD:$L DUZ_IN=/nonexistent DUZ_OUT=/tmp/stall.out DUZ_STALL=1
N=${3:-125}
(sleep 18; echo log on; echo mp_logecho 1; for i in 1 2 3 4 5 6; do echo bot_add_t; sleep 1; echo bot_add_ct; sleep 1; done; echo mp_freezetime; sleep $N; echo status; echo quit) | timeout 600 ./hlds_linux -game cstrike +port ${PORT:-27015} +maxplayers 16 +sv_lan 1 +mp_freezetime ${DUZ_FREEZE:-0} +host_framerate ${DUZ_HFR:-0.01} +clockwindow 1000 +map ${2:-aim_duztec} -norestart -nomaster -console > $1 2>&1
