#!/bin/bash
# usage: rundrop.sh NAME DX GIVE : ent1 (zero input, holds GIVE) drops active weapon at t>22; ent2 (CT, stopped) placed DX ahead
n=$1; dx=$2; G=$3
pkill -9 -f hlds_linux 2>/dev/null; sleep 2
python3 - $n <<'PY'
import sys
n=sys.argv[1]
open(f"/tmp/sb/{n}.in.csv","w").write("fwd,side,up,btn,pitch,yaw,msec,sel,seed\n"+"\n".join(["0,0,0,0,0,0,10,0,0"]*600)+"\n")
PY
env DUZ_DROP2GIVE="$DUZ_DROP2GIVE" DUZ_GIVE="$G" DUZ_DROP=$dx DUZ_2BOTS=1 DUZ_BOTSTOP=1 ~/rig/run.sh /tmp/sb/$n.in.csv /tmp/sb/$n.out.csv aim_duztec 30 >/dev/null 2>&1
grep -E "DUZDROP" /tmp/srv.log > /tmp/sb/$n.trace.txt; echo "$n: $(wc -l < /tmp/sb/$n.trace.txt) lines"
