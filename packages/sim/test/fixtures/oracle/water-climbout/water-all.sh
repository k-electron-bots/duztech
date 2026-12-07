#!/bin/bash
cd /tmp/sb
./runwater.sh water-bank-pitch20 -1792 -700 -150 250 0 -20 0 400
./runwater.sh water-bank-jump -1792 -700 -150 250 2 0 0 400
./runwater.sh water-bank-pitch45 -1792 -700 -150 250 0 -45 0 400
echo ALLDONE > /tmp/sb/water-all.done
