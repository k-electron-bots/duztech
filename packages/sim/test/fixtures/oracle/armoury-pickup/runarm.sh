#!/bin/bash
# usage: runarm.sh NAME ARMOURY_ITEM[,count] [GIVE_LIST]   (armoury_entity spawned on the replay bot at t>22; inventory/ammo logged per tick)
n=$1; A=$2; G=$3
pkill -9 -f hlds_linux 2>/dev/null; sleep 2
python3 - $n <<'PY'
import sys
n=sys.argv[1]
open(f"/tmp/sb/{n}.in.csv","w").write("fwd,side,up,btn,pitch,yaw,msec,sel,seed\n"+"\n".join(["0,0,0,0,0,0,10,0,0"]*600)+"\n")
PY
if [ -n "$G" ]; then export DUZ_GIVE="$G"; fi
env DUZ_ARMOURY=$A DUZ_SETPOS=-1400,-896,-27.9688 DUZ_BOTSTOP=1 ~/rig/run.sh /tmp/sb/$n.in.csv /tmp/sb/$n.out.csv aim_duztec 30 >/dev/null 2>&1
grep -E "DUZARM|DUZINV" /tmp/srv.log > /tmp/sb/$n.trace.txt; echo "$n: $(wc -l < /tmp/sb/$n.trace.txt) lines"
