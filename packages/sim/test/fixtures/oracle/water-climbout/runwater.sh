#!/bin/bash
# usage: runwater.sh NAME X Y Z FWD BTN PITCH YAW ROWS : bot teleported (DUZ_SETPOS) into the water channel, constant usercmd; per-row out.csv plus DUZW water-state lines
n=$1; X=$2; Y=$3; Z=$4; FWD=$5; BTN=$6; PITCH=$7; YAW=$8; R=${9:-400}
pkill -9 -f hlds_linux 2>/dev/null; sleep 2
python3 - $n $R $FWD $BTN $PITCH $YAW <<'PY'
import sys
n,R,fwd,btn,pitch,yaw=sys.argv[1],int(sys.argv[2]),*sys.argv[3:7]
open(f"/tmp/sb/{n}.in.csv","w").write("fwd,side,up,btn,pitch,yaw,msec,sel,seed\n"+"\n".join([f"{fwd},0,0,{btn},{pitch},{yaw},10,0,0"]*R)+"\n")
PY
env DUZ_TRACE=1 DUZ_WATER=1 DUZ_GIVE='weapon_usp,' DUZ_SETPOS=$X,$Y,$Z DUZ_BOTSTOP=1 ~/rig/run.sh /tmp/sb/$n.in.csv /tmp/sb/$n.out.csv aim_duztec 30 >/dev/null 2>&1
grep "^DUZW" /tmp/srv.log > /tmp/sb/$n.water.txt
grep -E "died|killed|Round|suicid" /tmp/srv.log | head -5 > /tmp/sb/$n.log.txt
echo done $n $(wc -l < /tmp/sb/$n.water.txt)
