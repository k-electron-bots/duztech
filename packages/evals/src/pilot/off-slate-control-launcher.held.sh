#!/bin/sh
# Review only. Invoking with an approved plan and explicit go-ahead starts the replica control.
set -eu
umask 077
[ "$#" -eq 5 ] || exit 2
root=$1; plan=$2; plan_hash=$3; output=$4; head=$5
[ -d "$root" ] && [ "$(/usr/bin/realpath "$root")" = "$root" ]
case "$plan:$output" in /*:/*) ;; *) exit 2 ;; esac
[ "$(/usr/bin/git -C "$root" rev-parse HEAD)" = "$head" ]
[ -z "$(/usr/bin/git -C "$root" status --porcelain)" ]
node=/usr/bin/node
entry=$root/node_modules/.pnpm/tsx@4.23.15/node_modules/tsx/dist/cli.mjs
wrapper=$root/packages/evals/src/pilot/off-slate-control-wrapper.ts
[ "$(/usr/bin/realpath "$entry")" = "$entry" ]
[ -f "$wrapper" ]
cd "$root"
# Replaces the entire inherited environment, including Node/loader and Git overrides.
exec /usr/bin/env -i PATH=/usr/bin:/bin TZ=UTC LC_ALL=C NO_COLOR=1 TSX_DISABLE_CACHE=1 \
  PILOT_EXECUTION_CWD="$root" "$node" "$entry" "$wrapper" "$plan" "$plan_hash" "$output" "$head"
