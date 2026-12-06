#!/bin/bash
# usage: run.sh IN.csv OUT.csv [map] [seconds]
cd ~/rig/hlds; . ~/rig/env.sh; export LD_LIBRARY_PATH=$PWD:$L DUZ_IN=$1 DUZ_OUT=$2 DUZ_T0=${DUZ_T0:-0}; rm -f $2
(sleep 18; echo log on; echo mp_logecho 1; echo bot_add_t; sleep 1; [ -n "$DUZ_BOTSTOP" ] && echo bot_stop 1; [ -n "$DUZ_2BOTS" ] && echo bot_add_ct; sleep 1; echo mp_freezetime; echo mp_roundtime 0.2; [ -n "$DUZ_3BOTS" ] && echo bot_add_ct; [ -n "$DUZ_KILL" ] && echo bot_kill t; sleep 1; for i in 1 2 3 4 5 6 7 8 9 10 11 12; do echo sv_restartround 1; sleep 3; done; sleep ${4:-25}; echo status; echo quit) | timeout 110 ./hlds_linux -game cstrike +maxplayers 8 +sv_lan 1 +mp_freezetime ${DUZ_FREEZE:-0} +host_framerate ${DUZ_HFR:-0.01} +clockwindow 1000  +map ${3:-de_dust2} -norestart -nomaster -console > /tmp/srv.log 2>&1
