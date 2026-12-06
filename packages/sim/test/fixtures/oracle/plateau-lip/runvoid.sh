#!/bin/bash
# usage: runvoid.sh NAME X Y Z ROWS : bot teleported (DUZ_SETPOS) over the void, zero input, record origin/health
n=$1; X=$2; Y=$3; Z=$4; R=${5:-2400}
pkill -9 -f hlds_linux 2>/dev/null; sleep 2
python3 - $n $R <<'PY'
import sys
n,R=sys.argv[1],int(sys.argv[2])
open(f"/tmp/sb/{n}.in.csv","w").write("fwd,side,up,btn,pitch,yaw,msec,sel,seed\n"+"\n".join(["0,0,0,0,0,0,10,0,0"]*R)+"\n")
PY
env DUZ_TRACE=1 DUZ_GIVE='weapon_usp,' DUZ_SETPOS=$X,$Y,$Z DUZ_BOTSTOP=1 ~/rig/run.sh /tmp/sb/$n.in.csv /tmp/sb/$n.out.csv aim_duztec ${6:-40} >/dev/null 2>&1
grep -E "DUZ|died|killed|Round|world|suicid|fell" /tmp/srv.log | grep -v "DUZTRACE\|DUZBONE" | head -20 > /tmp/sb/$n.log.txt
echo done $n; wc -l /tmp/sb/$n.out.csv
