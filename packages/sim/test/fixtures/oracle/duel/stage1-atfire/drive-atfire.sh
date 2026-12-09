#!/bin/bash
# sequential stage-1 driver: all 40 cells x r1,r2. one hlds at a time. status in /tmp/s1n/status.txt
exec 9>/tmp/s1n/drive.lock; flock -n 9 || exit 1
cd /tmp/s1n
CELLS=$(ls in/*.in1.csv | sed 's#in/##; s#\.in1\.csv##')
for r in ${RUNS:-1 2}; do for id in ${ONLY:-$CELLS}; do
  [ -f out/$id-r$r.done ] && continue
  rows=$(wc -l < in/$id.in1.csv)
  unset DUZ_FRAMELOG DUZ_OUTPZ DUZ_HELMET2 DUZ_FIRST DUZ_DROP DUZ_KILLDELAY DUZ_DROPT DUZ_PROBE DUZ_PROBEROW DUZ_TRACE DUZ_BRUSH DUZ_HBDUMP
  export DUZ_GIVE1=weapon_glock18 DUZ_GIVE2=weapon_usp DUZ_POS1=-2499.99,-987.99,-27.9688 DUZ_POS2=-1929.99,-987.99,-27.9688 DUZ_YAW1=0 DUZ_YAW2=180 DUZ_HP1=100 DUZ_HP2=9999 DUZ_ARMOR1=0 DUZ_ARMOR2=0
  export DUZ_IN1=/tmp/s1n/in/$id.in1.csv DUZ_IN2=/tmp/s1n/in/$id.in2.csv DUZ_OUT1=/tmp/s1n/out/$id-r$r.out1.csv DUZ_OUT2=/tmp/s1n/out/$id-r$r.out2.csv
  pkill hlds_linux; sleep 1
  nice bash ~/rig/run-duel-s1.sh $id-r$r $((rows+1)) > /dev/null 2>&1
  L=~/rig/hlds/$id-r$r.srv.log
  grep -a -E '^DUZ(FB|DMG|KILL|KICK|HITF|DROP) |^DUZPOSEF? ' $L | sed 's/ frame=[-0-9.]*//' > out/$id-r$r.events.txt
  grep -a '^DUZPOSEF ' $L > out/$id-r$r.posef-raw.txt
  echo "$(date +%T) $id r$r rows=$rows out1=$(wc -l < out/$id-r$r.out1.csv) out2=$(wc -l < out/$id-r$r.out2.csv) ev=$(wc -l < out/$id-r$r.events.txt) seg=$(grep -ac Segmentation $L)" >> status.txt
  touch out/$id-r$r.done
done; done
echo "ALL DONE $(date +%T)" >> status.txt
