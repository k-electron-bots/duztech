#!/bin/bash
# USP silencer toggle -> fire-blocked duration. usage: runsil.sh NAME
n=$1
pkill -9 -f hlds_linux 2>/dev/null; sleep 2
python3 - $n <<'PY'
import sys
n=sys.argv[1]
R=[]
R+= ["0,0,0,0,0,0,10,10,0"]+["0,0,0,0,0,0,10,0,0"]*299        # rows 0..299: select USP (sel=10), idle
R+= ["0,0,0,2048,0,0,10,0,0"]                                   # row 300: single-tick IN_ATTACK2 (scope/silencer toggle)
R+= ["0,0,0,%d,0,0,10,0,0" % (1 if i%2==0 else 0) for i in range(500)]                                  # rows 301..800 (alternate press/release: USP is semi-auto): hold IN_ATTACK
open(f"/tmp/sb/{n}.in.csv","w").write("fwd,side,up,btn,pitch,yaw,msec,sel,seed\n"+"\n".join(R)+"\n")
PY
env DUZ_TRACE=1 DUZ_GIVE='weapon_usp,' DUZ_SETPOS=-1400,-896,-27.9688 DUZ_BOTSTOP=1 ~/rig/run.sh /tmp/sb/$n.in.csv /tmp/sb/$n.out.csv aim_duztec 14 >/dev/null 2>&1
echo done $n; head -2 /tmp/sb/$n.out.csv | cut -c1-200; wc -l /tmp/sb/$n.out.csv
