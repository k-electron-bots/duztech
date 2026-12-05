#!/bin/bash
# Clean build of public ReGameDLL_CS (stock cmake: REGAMEDLL_FIXES + REGAMEDLL_ADD) plus the private replay hook.
set -e
M=~/m32; F=$(cat $M/flags); LL="$M/lib32:$M/usr/lib32:$M/usr/lib/gcc/x86_64-linux-gnu/11/32"
cd /tmp && [ -d rgd ] || git clone --depth 1 https://github.com/rehlds/ReGameDLL_CS.git rgd
cd rgd && git apply "$(dirname "$0")/duz-replay-hook.patch" 2>/dev/null || git apply "$OLDPWD/duz-replay-hook.patch"
mkdir -p b && cd b
cmake .. -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_FLAGS="$F" -DCMAKE_CXX_FLAGS="$F" -DCMAKE_SHARED_LINKER_FLAGS="-Wl,-rpath-link,$LL" -DCMAKE_EXE_LINKER_FLAGS="-Wl,-rpath-link,$LL"
make regamedll   # run via setsid if your shell kills background jobs; about 2-4 min
