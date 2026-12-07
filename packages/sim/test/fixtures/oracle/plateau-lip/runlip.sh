#!/bin/bash
# usage: runlip.sh NAME X Y Z YAW FWD ROWS : bot teleported (DUZ_SETPOS) onto the plateau, walks FWD u/s along yaw YAW (deg), records per-row state
n=$1; X=$2; Y=$3; Z=$4; YAW=$5; FWD=$6; R=${7:-1500}
pkill -9 -f hlds_linux 2>/dev/null; sleep 2
python3 - $n $R $YAW $FWD <<'PY'
import sys
n,R,yaw,fwd=sys.argv[1],int(sys.argv[2]),sys.argv[3],sys.argv[4]
open(f"/tmp/sb/{n}.in.csv","w").write("fwd,side,up,btn,pitch,yaw,msec,sel,seed\n"+"\n".join([f"{fwd},0,0,0,0,{yaw},10,0,0"]*R)+"\n")
PY
env DUZ_TRACE=1 DUZ_GIVE='weapon_usp,' DUZ_SETPOS=$X,$Y,$Z DUZ_BOTSTOP=1 ~/rig/run.sh /tmp/sb/$n.in.csv /tmp/sb/$n.out.csv aim_duztec ${8:-40} >/dev/null 2>&1
grep -E "DUZ|died|killed|Round|world|suicid|fell|remove|Dropped" /tmp/srv.log | grep -v "DUZTRACE\|DUZBONE" | head -40 > /tmp/sb/$n.log.txt
echo done $n; wc -l /tmp/sb/$n.out.csv
