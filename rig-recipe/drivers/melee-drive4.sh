#!/bin/bash
until grep -q '^DONE' /tmp/melee/results3.txt 2>/dev/null; do sleep 5; done
sleep 2
touch /tmp/melee/results4.txt
run() {
  grep -q "^$1 " /tmp/melee/results4.txt && return
  pkill -9 -f hlds_linux 2>/dev/null; sleep 2
  DUZ_TRACE=1 DUZ_GIVE=weapon_knife DUZ_SETPOS=$3 DUZ_V2_POS=-1152,-896,-27.9688 \
  DUZ_V2_YAW=0 DUZ_V2_PITCH=0 DUZ_BOTSTOP=1 DUZ_2BOTS=1 \
  ~/rig/run.sh /tmp/in-$2.csv /tmp/melee/out-$1.csv aim_duztec 10
  tr=$(grep DUZTRACE /tmp/srv.log | tail -1)
  python3 - "$1" "$tr" <<'PY'
import csv,sys
name=sys.argv[1]
try:
    rows=list(csv.reader(open('/tmp/melee/out-%s.csv'%name)))
    vic=[r for r in rows[1:] if r[1]=='2']
    att=[r for r in rows[1:] if r[1]=='1']
    h0=[r[11] for r in vic if r[0]=='299']; h1=[r[11] for r in vic if r[0]=='301']
    na=[r[21] for r in att if r[0]=='300']
    open('/tmp/melee/results4.txt','a').write('%s hp299=%s hp301=%s nextatk300=%s trace=[%s]\n'%(name,h0,h1,na,sys.argv[2]))
except Exception as e:
    open('/tmp/melee/results4.txt','a').write('%s ERROR %s\n'%(name,e))
PY
}
for p in -15 -20 -24 -25 -25.5 -26 -27 -28 -30 -34; do run swingn$p hswingn$p -1192,-896,-27.9688; done
for p in -20 -42 -50 -60; do run stabn$p hstabn$p -1176,-896,-27.9688; done
echo DONE >> /tmp/melee/results4.txt
