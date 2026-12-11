# Restore the archived OBS v3 HLDS reference rig

This is the OBS v3 bridge-only recipe at `6bdd30ea35bcf0e5cb61115ea8d5b211d2b7ea0b` (PR #1005). Detach a separate checkout at exactly `6bdd30ea35bcf0e5cb61115ea8d5b211d2b7ea0b` for the build and replay tools, v3 weights and historical fixture inputs. Current OBS v4 `main` rejects the OBS v3 weights. The depot evidence is in this recipe branch, so use its absolute path from the detached checkout. Use a disposable HLDS install and a disposable ReGameDLL source checkout. Do not copy any probe patch from the older duel rig. No retail executable, DLL or BSP is distributed here.

## Pins and validation status

Measured on December 10, 2026, fresh Ubuntu 22.04.5 LTS amd64. Treat the historical and restored executable hashes as distinct. A matching engine version is not proof of a matching executable or behavior.

| Asset | MD5 | SHA-256 |
|---|---|---|
| Historical `hlds_linux` used for committed v3 evidence | `86a1107b118d4b7f15a25b9b2bd9022a` | Not recorded |
| Untouched Steam `hlds_linux`, restored | `53a8bd123a240cdde9242448d5bb199a` | `00740520c04a9bd76c2eaa3f6d6744ab74da93577a919018741045c7665e0497` |
| Untouched Steam `engine_i486.so`, restored | `6e948c23fdfd3445246586a984f8e71f` | `31ff0e221742d46567de9b0c215471bb37238a603b7b11a70e2c2671c55da899` |
| Bridge-only `cs.so`, historical pin reproduced | `656806f0dbae4b9aadf811f0dcdf249c` | `7047e78e78215a931d9bd11023f192dada77db32cffefd9507a84c34bb216479` |
| `aim_duztec.bsp` | `d7acceed15d31d80285eb400c5ebc435` | `4e949f6f122c0aa0253847631e22cc906f0b5ffce217580ef68bc9aea3fdc2fc` |
| `aim_duztec.nav` | `5d6f3432565b025fc53b5d118be31708` | `d35abb2346a73c91aa44260abcfa784f489e2ac3979760f13461086e85857a08` |
| `BotProfile.db` | `3f6a3bfca882f491357213a2ff1bcd00` | `d35bac20abd7c3b9a1b173b6829b1e2a2665cfbd7cc0c77296f1507eb3db6e32` |
| `server.cfg` | `b612e239d28f9f3c1692177668f00a8f` | `6cd9baf898f41fceaba49c79c06da96f9bb1943121cc268790c0dc0cfbd7646b` |

At restore, the untouched executable booted with the retail game DLL on loopback and the pinned map, banner `Protocol version 48`, `Exe version 1.1.2.7/Stdio (cstrike)`, `Exe build: 01:34:04 Oct 8 2024 (10211)`. Steam initialized and master server communication was disabled. The earlier rig recipe used a changed ELF interpreter. We did not recreate that executable or otherwise patch the retail executable. The restored host was subsequently approved for bridge-mode native work only after the v3 checks below. This does not qualify Stage 1 or authorize accumulation. Keep eval-hours at zero until all remaining run gates are accepted. Do not compile the v4 adapter until its shared OBS fixture is landed.

## Toolchain

Host tools measured: GCC/G++ `11.4.0-1ubuntu1~22.04.3`, GNU ld 2.38, CMake 3.22.1. Extract the following Ubuntu Jammy amd64 `.deb` files, without installing globally, with `dpkg-deb -x <file> /home/sandbox/m32`. These packages carry 32-bit libraries and headers. Verify archive SHA-256; if the apt mirror advances, use an official Ubuntu snapshot with these exact versions rather than silently substituting it.

| Package | Version | SHA-256 |
|---|---|---|
| `lib32gcc-11-dev` | `11.4.0-1ubuntu1~22.04.3` | `5bb9b32d03d4bfef99c8e5a472289550768fadf70c366c83f237838995c894db` |
| `lib32stdc++-11-dev` | `11.4.0-1ubuntu1~22.04.3` | `56302c0ceb3fd7d2c4a57a7bb9f20d8b0cc070e4878a0a21572ea2f0b0a3cf10` |
| `lib32gcc-s1` | `12.3.0-1ubuntu1~22.04.3` | `23248c38988ab60d24666ab0bbf52396f215c51ebea158f68568f89d27dde197` |
| `lib32stdc++6` | `12.3.0-1ubuntu1~22.04.3` | `dbdf0b19c2e0cb8d43921d4650851cab7637cee78d6442c7ca734cc457f5f565` |
| `libc6-dev-i386` | `2.35-0ubuntu3.19` | `a041bc34f1e72c2b20d09185e1b4caf3e7c46c955c1818c0130a6fbefc047a81` |
| `libc6-i386` | `2.35-0ubuntu3.19` | `763c32cb731c09bc10cae5e41bcde94e1fd967fe9de3c61d278dd709c64e87c5` |

Only change sysroot linker scripts, not the retail files:

```bash
M=/home/sandbox/m32
LL="$M/lib32:$M/usr/lib32:$M/usr/lib/gcc/x86_64-linux-gnu/11/32"
printf 'OUTPUT_FORMAT(elf32-i386)\nGROUP ( %s/lib32/libc.so.6 %s/usr/lib32/libc_nonshared.a AS_NEEDED ( %s/lib32/ld-linux.so.2 ) )\n' "$M" "$M" "$M" > "$M/usr/lib32/libc.so"
rm -f "$M/usr/lib32/libm.so"
printf 'OUTPUT_FORMAT(elf32-i386)\nGROUP ( %s/lib32/libm.so.6 )\n' "$M" > "$M/usr/lib32/libm.so"
```

## Restore the game install

1. Download SteamCMD from `https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz` (bootstrap SHA-256 `cebf0046bfd08cf45da6bc094ae47aa39ebf4155e5ede41373b579b8f1071e7c`). Extract into a disposable directory and set `S` to its absolute path. Set `H` to a separate disposable HLDS install. Run from `S`:

   ```bash
   "$M/lib32/ld-linux.so.2" --library-path "$M/lib32:$M/usr/lib32:$S/linux32" \
     "$S/linux32/steamcmd" +force_install_dir "$H" +login anonymous \
     +app_set_config 90 mod cstrike +app_update 90 validate +quit
   ```

   Code 42 means relaunch after self-update. After a direct-loader bootstrap, if the update files landed in the sysroot, copy its `linux32`, `linux64`, `package` and `public` directories into `S` before retrying. Verify app 90 build `15961496`, depots `4:3422820008550101176` and `1006:4559160656493359681` in `steamapps/appmanifest_90.acf`. Shared app 70 build `15961492` and app 10 build `12934623` were present. Steam Console Client was `1794537082` on restore. Do not assume a later app update preserves these pins.
2. In a dedicated local profile, link `~/.steam/sdk32/steamclient.so` to `$H/steamclient.so` (restored SHA-256 `7cceb10c5c24beed4684803c808bb88ec9c3c29df39347bad3ca6edf666ecf8e`). Do not overwrite an unrelated install's link. Confirm `hlds_linux` still requests `/lib/ld-linux.so.2`; the external loader is used at runtime, not written into the executable.
3. Download the GameBanana archive `https://gamebanana.com/dl/463217` and verify ZIP MD5 `82d3367a524a86ff01a9c204650784bf`. Extract only `aim_duztec.bsp` into `$H/cstrike/maps`. Copy `packages/sim/test/fixtures/oracle/nav-hiding-spots/aim_duztec.nav` from this repository next to it. Copy `rig-recipe/eval/BotProfile.db.txt` as `$H/cstrike/BotProfile.db`. From the pristine Steam `server.cfg` (MD5 `6704d8070f51b7f47fb00a2e665f857e`), append exactly `printf 'mp_freezetime 0\n' >> "$H/cstrike/server.cfg"` once. Verify all four installed hashes above.

## Build the exact bridge DLL

With the repo checkout at `R`, make a full upstream checkout of `https://github.com/rehlds/ReGameDLL_CS.git` at `/tmp/rgd-eval-clean`, detach at `1f16a7f25c14225931f8df1abc51f68d18ded839`, and confirm `git rev-list --count HEAD` is `844`. Apply only `python3 "$R/rig-recipe/eval/install.py" /tmp/rgd-eval-clean`. The bridge include SHA-256 is `2eb4c363ccddb63a481f3ebd204e03bb9f9826017a1ce4544dc656e99ef64205`; installer SHA-256 is `82cddd28d787004e325d5e45d3513d0415ef50b1deb65d92b34762ff1fc0dffc`.

```bash
cd /tmp/rgd-eval-clean
F=$(cat "$R/rig-recipe/m32-flags.txt")
cmake -S . -B b -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_CXX_FLAGS="$F -DDUZ_EVAL_BRIDGE" \
  -DCMAKE_SHARED_LINKER_FLAGS="-Wl,-rpath-link,$LL" \
  -DCMAKE_EXE_LINKER_FLAGS="-Wl,-rpath-link,$LL"
cmake --build b --target appversion
python3 - <<'PY'
from pathlib import Path
import re

p = Path('regamedll/version/appversion.h')
data = p.read_bytes()
assert b'APP_VERSION "5.30.0.844-dev+m"' in data
assert b'APP_COMMIT_SHA "1f16a7f"' in data
assert b'APP_COMMIT_URL "https://github.com/rehlds/ReGameDLL_CS/commit/"' in data
for name, value in ((b'DATE', b'Dec 10 2026'), (b'TIME', b'20:45:27')):
    data, n = re.subn(rb'(#define APP_COMMIT_' + name + rb' ")[^"\r\n]+',
                      lambda m: m[1] + value, data)
    assert n == 1
p.write_bytes(data)
PY
printf '%s  %s\n' 8e13d696efe35db837198ce90e7b41ab5872f5da342c9db891724d52908fa05a \
  regamedll/version/appversion.h | sha256sum -c -
cmake --build b --target regamedll -j2
printf '%s  %s\n' 7047e78e78215a931d9bd11023f192dada77db32cffefd9507a84c34bb216479 \
  b/regamedll/cs.so | sha256sum -c -
```

The upstream generator uses wall time in the display-only banner when it first generates `appversion.h`. The pinned header sets just those generated metadata fields, preserving the historical bytes. With a new wall-clock timestamp the same source and toolchain produced a different DLL. Check both hashes before installing `cs.so` into the isolated cstrike tree. Do not use a nonmatching build as the approved reference.

## Non-eval retail startup check and native run gates

With the retail game DLL still in place, no eval socket, and no other HLDS process running, the startup check was:

```bash
cd "$H"
export LD_LIBRARY_PATH="$H:$LL"
(sleep 5; printf 'version\nquit\n') | env -u DUZ_EVAL_SOCKET \
  timeout 12 nice "$M/lib32/ld-linux.so.2" "$H/hlds_linux" \
  -game cstrike +ip 127.0.0.1 +port 27116 +maxplayers 2 +sv_lan 1 \
  +mp_freezetime 0 +clockwindow 1000 +map aim_duztec -norestart -nomaster -console
```

The exported library path is deliberate; passing only a loader `--library-path` did not initialize the Steam child process in the restore check. The historical `smoke.sh` invokes `./hlds_linux` directly and does not yet cover this external-loader path. When adding support, keep one nice'd HLDS, fixed 10 ms command msec, loopback, private short socket paths, and the bounded launcher. Do not accept a run on its build banner alone: check the installed pins first, keep modes explicit in the envelopes, and rerun the v3 fixed-command self-repeat and shared terrain checks before proposing a new reference host. Smoke placement is pre-tick-0 and two-seat only; no out-of-command writes during play and no smoke in 6v6 or accumulation. The accepted-policy, counters and independent review gates still apply after restoration. No matching host pair or eval-hours resulted from this restore.

### December 10 depot-host v3 equivalence check

Scope: the interpreter-change hypothesis is resolved only at the behavioral surface of the bridge comparators below. They show fixture-level equivalence there, not binary equivalence or proof of how the historical executable bytes were produced. Stage 1 stays pinned to historical `86a1107b`: the recorded fixtures used legacy DLL `8d4c461eb157adbb7efec86fad23b69d` and different setup and command hooks. No Stage 1 captures were attempted or transferred. Requalifying that separate lane would require the exact legacy DLL and a separate matching fixture replay.

All runs below were OBS v3, zero-hour checks with untouched executable `53a8bd12` and exact bridge DLL `656806f0`. The only local launcher change was to replace `nice ./hlds_linux` with `nice "$HLDS_LOADER" "$host/hlds_linux"` where `HLDS_LOADER` was `/home/sandbox/m32/lib32/ld-linux.so.2`; the exported `LD_LIBRARY_PATH` was inherited as above. Launch modes, port, seat setup and command inputs were unchanged.

- The new scripted command capture and both historical traces use the exact same command bytes (`0dd4580e2b2efa5b63f6fa5c50e9fc451a5a3f4db3c15b97642f983ba39f8def`). All living command and decision rows, visibility rows, seven ordered events and the terminal were byte-identical to both historical traces. T elimination at command 101, 100 live ticks. Both comparisons have 10 excluded corpse position/velocity differences, first at tick 100, seat 2, post-command `feet.x`. No living or event difference before or after the corpse difference.
- All 17 native terrain cases passed. The entire raw terrain file matches the historical `terrain-native.txt` byte for byte (SHA-256 `e99abcbb06c067121e9dcd0f5d1214810045b9733f694b2ee630f6efc3f740de`).
- At weights SHA-256 `ccc1a1d76e139c44fe7f912fe0ad6878a310ad804f4b28ee842eb1551f28c83d`, temperature 1, match seed 1 and cell 0, the shared policy reproduced 400/400 and 1920/1920 actions from each run's recorded observations byte for byte. The 2-seat recheck SHA-256 is `6925c6a6da142547f06830ba0aaf9f371f6ca72139c8df085bb338c9816471a9`. The new 12-seat recheck SHA-256 is `c313a9f5f206c3b7c216f3a6d823607974fff96dc18cddc25af73351e5877cd6`. This is a within-run, same-observation check. The historical live observation streams are not committed, so those run figures are not evidence for this check or paired identical-input evidence. Both new policy runs remained censored with no winner and no gun kills. The 12-seat run was native-spawn, with all non-policy modes off.

The replay tools must run from the archived checkout above, with its historical workspace dependencies. For offline policy replay, run the following in that detached checkout, setting `E` to the absolute path to `rig-recipe/eval/evidence/depot-host-v3` in the recipe branch checkout:

```bash
set -euo pipefail
test "$(git rev-parse HEAD)" = 6bdd30ea35bcf0e5cb61115ea8d5b211d2b7ea0b
pnpm --filter @duztech/evals... install --frozen-lockfile --ignore-scripts
(cd "$E"; sha256sum -c SHA256SUMS)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
for n in 2 12; do
  gzip -dc "$E/policy-$n.jsonl.gz" > "$tmp/policy-$n.jsonl"
  tsx packages/evals/scripts/hlds-recheck-policy.ts "$tmp/policy-$n.jsonl" \
    packages/evals/weights/bc-v1.json "$E/policy-$n.json" | tee "$tmp/recheck-$n.json"
  diff -u "$E/recheck-$n.json" "$tmp/recheck-$n.json"
done
```

For the historical trace check, from the same detached checkout pass `$E/native.trace.txt` and `$E/commands.jsonl` to `compare-repeats.py` with the historical trace and command file in that checkout, then compare the raw living `P`/`F`, `H`/`S`/`V`, event `E` and terminal `Q` rows literally. The gate accepted these comparators on December 10, 2026, and adopted `53a8bd12` for bridge-mode native work only. Stage 1 stays on `86a1107b`. The acceptance does not require action SHA equality across different live observation streams. The 10 corpse differences are in the watch record and within the measured noise floor. No v4 adapter or counted matches resulted from these checks.
