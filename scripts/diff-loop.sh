#!/bin/sh
# Local differential loop: replay every stored rig fixture through the sim, compare, print the divergence table and the diff
# against the last run. CPU-light, no rig needed. Usage: scripts/diff-loop.sh [scenario-regex]
cd "$(dirname "$0")/../packages/sim" || exit 1
[ -n "$1" ] && export DUZ_DIFF_ONLY="$1"
DUZ_DIFF_LOOP=1 nice npx vitest run test/differential-loop.test.ts --reporter=basic 2>&1 | grep -v -E '^(stdout \||$)|RUN|Test Files|Tests |Start at|Duration|✓|npm notice' 
