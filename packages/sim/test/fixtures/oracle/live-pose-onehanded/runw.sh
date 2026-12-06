#!/bin/bash
# usage: runw.sh name   walking probe of the replay bot (ent 1, USP): idle, forward, strafe, back, idle; DUZ_BONEDUMP1 dumps ent 1
n=$1
pkill -9 -f hlds_linux 2>/dev/null; sleep 2
python3 - $n <<'PY'
import sys
n=sys.argv[1]
rows=[("0,0,0,0,0,0,10")]*300+["250,0,0,0,0,0,10"]*100+["0,250,0,0,0,0,10"]*60+["-250,0,0,0,0,0,10"]*60+["0,0,0,0,0,90,10"]*40+["250,0,0,0,0,90,10"]*60+["0,0,0,0,0,90,10"]*60
open(f"/tmp/sb/{n}.in.csv","w").write("fwd,side,up,btn,pitch,yaw,msec,sel,seed\n"+"\n".join(r+",0,0" for r in rows)+"\n")
PY
env DUZ_BONEDUMP1=${BD:-4} DUZ_TRACE=1 DUZ_GIVE='weapon_usp,' DUZ_SETPOS=-1300,-896,-27.9688 DUZ_V2_POS=-1000,-896,-27.9688 DUZ_V2_YAW=0 DUZ_V2_PITCH=0 DUZ_2BOTS=1 DUZ_BOTSTOP=1 ~/rig/run.sh /tmp/sb/$n.in.csv /tmp/sb/$n.out.csv aim_duztec 14 >/dev/null 2>&1
grep -E "DUZBONE1|DUZBONEHDR1" /tmp/srv.log > /tmp/sb/$n.trace.txt
echo "$n: $(wc -l < /tmp/sb/$n.trace.txt) lines"; grep DUZBONEHDR1 /tmp/sb/$n.trace.txt | awk 'NR%25==1' | cut -c1-330 | head -20
