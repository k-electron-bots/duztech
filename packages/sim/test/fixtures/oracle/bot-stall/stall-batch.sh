#!/bin/bash
# usage: stall-batch.sh LANE RUN1 RUN2 ...: sequential runs on port 27015+LANE
L=$1; shift
for r in "$@"; do PORT=$((27015+L)) ./run-stall.sh /tmp/stall-$r.log aim_duztec 125; done
