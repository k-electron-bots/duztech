#!/usr/bin/env bash
# Pass an isolated HLDS install already containing the source-built eval DLL.
set -euo pipefail
host=$(realpath "$1"); out=$(realpath -m "$2"); shift 2
here=$(dirname -- "$(realpath "$0")")
if pgrep -x hlds_linux; then echo 'Another HLDS is active' >&2; exit 1; fi
umask 077
seats=2
if [[ ${1:-} == --twelve ]]; then
  shift
  seats=12
  if [[ ${1:-} != --policy ]]; then echo '12 seats require a policy preflight' >&2; exit 1; fi
fi
mkdir "$out"
# Set gate flags before either process starts. The preflight peer and native
# process inherit the same mode flags; no command below reassigns them.
unset DUZ_EVAL_SMOKE DUZ_EVAL_TRACE DUZ_EVAL_TERRAIN DUZ_DUEL DUZ_IN
export DUZ_EVAL_SOCKET="$out/eval.sock" DUZ_EVAL_SEATS="$seats"
if [[ $seats == 2 ]]; then export DUZ_EVAL_SMOKE=1; fi
if [[ ${1:-} == --terrain ]]; then
  export DUZ_EVAL_TERRAIN="$out/terrain.in"
  repo=$(realpath "$here/../..")
  tsx "$repo/packages/evals/scripts/hlds-terrain.ts" > "$DUZ_EVAL_TERRAIN"
  python3 "$here/terrain-peer.py" "$out/eval.sock" "$out/terrain.out" > "$out/peer.log" 2>&1 &
elif [[ ${1:-} == --policy ]]; then
  shift
  repo=$(realpath "$here/../..")
  tsx "$repo/packages/evals/scripts/hlds-peer.ts" "$out/eval.sock" "$@" "$out/policy" > "$out/peer.log" 2>&1 &
else
  export DUZ_EVAL_TRACE=1
  python3 "$here/smoke.py" "$out/eval.sock" "$out/native.trace" "$@" > "$out/peer.log" 2>&1 &
fi
peer=$!
trap 'kill "$peer" 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do [[ ! -S $out/eval.sock ]] || break; sleep .1; done
[[ -S $out/eval.sock ]]
cd "$host"
export LD_LIBRARY_PATH="$host:${HLDS_LIBRARIES:?Set 32-bit library path}"
launcher=("$host/hlds_linux")
if [[ -n ${HLDS_LOADER:-} ]]; then launcher=("$HLDS_LOADER" "${launcher[@]}"); fi
{
  sleep 18
  printf '%s\n' 'bot_enable 1' 'bot_quota 0' 'mp_limitteams 0' 'mp_autoteambalance 0'
  for ((i=1; i<=seats; i++)); do
    team=t
    if ((i%2==0)); then team=ct; fi
    printf 'bot_add_%s Duz%d\n' "$team" "$i"
  done
  printf '%s\n' 'sv_restartround 1'
  sleep 14
  echo quit
} | \
  timeout 58 nice "${launcher[@]}" -game cstrike +ip 127.0.0.1 +port 27116 +maxplayers "$seats" +sv_lan 1 +mp_freezetime 0 +clockwindow 1000 +map aim_duztec -norestart -nomaster -console > "$out/server.log" 2>&1 &
server=$!
status=0
wait "$peer" || status=$?
# HLDS quits itself on STOP; this also waits for bounded startup failure handling.
wait "$server" || true
cat "$out/peer.log"
exit "$status"
