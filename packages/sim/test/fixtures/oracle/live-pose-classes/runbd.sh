#!/bin/bash
# usage: run.sh name dist pitch   (stab, attack2 at row 300)
n=$1; d=$2; p=$3
pkill -9 -f hlds_linux 2>/dev/null; sleep 2
python3 - $n $p <<'PY'
import sys
n,p=sys.argv[1],sys.argv[2]
rows=[f"0,0,0,0,{p},0,10"]*300+[f"0,0,0,2048,{p},0,10"]+[f"0,0,0,0,{p},0,10"]*120
open(f"/tmp/sb/{n}.in.csv","w").write("fwd,side,up,btn,pitch,yaw,msec,sel,seed\n"+"\n".join(r+",0,0" for r in rows)+"\n")
PY
SP=$(python3 -c "print(f'{-1152-$d},-896,-27.9688')")
env DUZ_V2_BTN=${VB:-0} DUZ_V2_GIVE=${GV:-weapon_usp} DUZ_FRAMELOG=1 DUZ_GAITLOG=1 DUZ_BONEDUMP=${BD:-50} DUZ_TRACE=1 DUZ_GIVE='weapon_knife,' DUZ_SETPOS=$SP DUZ_V2_POS=-1152,-896,-27.9688 DUZ_V2_YAW=${VY:-0} DUZ_V2_PITCH=${VP:-0} DUZ_2BOTS=1 DUZ_BOTSTOP=1 ~/rig/run.sh /tmp/sb/$n.in.csv /tmp/sb/$n.out.csv aim_duztec 14 >/dev/null 2>&1
grep -E "DUZKNIFE|DUZBULLET|DUZBONE|DUZGAIT|DUZFRAME" /tmp/srv.log > /tmp/sb/$n.trace.txt
echo "$n: $(wc -l < /tmp/sb/$n.trace.txt) trace lines; $(cat /tmp/sb/$n.trace.txt | head -4 | tr '\n' '|')"
