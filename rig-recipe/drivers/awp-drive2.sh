#!/bin/bash
touch /tmp/awp/results2.txt
run() {
  grep -q "^$1 " /tmp/awp/results2.txt && return
  pkill -9 -f hlds_linux 2>/dev/null; sleep 2
  if [ -n "$3" ]; then V="DUZ_V2_POS=-1152,-896,-27.9688 DUZ_V2_YAW=0 DUZ_V2_PITCH=0 DUZ_2BOTS=1"; fi
  env DUZ_TRACE=1 DUZ_GIVE=weapon_awp DUZ_SETPOS=$2 $V DUZ_BOTSTOP=1 \
  ~/rig/run.sh /tmp/in-$1.csv /tmp/awp/out-$1.csv aim_duztec 12 >/dev/null 2>&1
  f=$(grep -E 'DUZFOV' /tmp/srv.log | tr '\n' ';')
  python3 - "$1" "$f" <<'PY'
import csv,sys
name,fov=sys.argv[1],sys.argv[2]
try:
    rows=list(csv.reader(open('/tmp/awp/out-%s.csv'%name)))
    vic=[r for r in rows[1:] if r[1]=='2']; att=[r for r in rows[1:] if r[1]=='1']
    def col(rows_,r,c): return [x[c] for x in rows_ if x[0]==str(r)]
    o=[]
    for r in (298,299,300,301,302,305,350,444,445,446,447,448,449,450,550,555,560):
        o.append('r%d:hp=%s clip=%s na=%s shots=%s'%(r,col(vic,r,11),col(att,r,17),col(att,r,21),col(att,r,16)))
    open('/tmp/awp/results2.txt','a').write('%s %s fov=[%s]\n'%(name,' '.join(o),fov[:800]))
except Exception as e:
    open('/tmp/awp/results2.txt','a').write('%s ERROR %s\n'%(name,e))
PY
}
case "$1" in
a) run awp1-pb -1128,-896,-27.9688 2; run awp2-512 -1664,-896,-27.9688 2;;
b) run awp3-cycle -1192,-896,-27.9688; run awp4-reload -1192,-896,-27.9688;;
c) run awp5-zoom -1192,-896,-27.9688; run awp6-zoomfire -1192,-896,-27.9688; run awp7-zoomreload -1192,-896,-27.9688;;
esac
