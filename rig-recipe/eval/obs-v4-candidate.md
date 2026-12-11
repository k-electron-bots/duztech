# OBS v4 bridge candidate: native run on hold

Protocol 2 is unchanged. The native header advertises OBS 4; only the handshake constants and formatting change in C++. The shared encoder derives both angular features from existing inputs. No historical bytes or fixtures are rewritten.

## Reproduction

Use the pinned Ubuntu packages, G++ 11.4, CMake 3.22.1, linker flags, ReGameDLL source checkout at 1f16a7f25c14225931f8df1abc51f68d18ded839 and generated banner metadata in the [OBS v3 archive](rebuild.md), but run the installer from this candidate checkout using its `bridge.inc`. The candidate include SHA-256 is `5f346319a92d638bee9ca94aeb77a7408b8dc46e5db1f919c354bad562f6f127`; the unchanged installer is `82cddd28d787004e325d5e45d3513d0415ef50b1deb65d92b34762ff1fc0dffc`. Incremental and fresh build directories at `/tmp/rgd-eval-clean` produced identical `cs.so`: MD5 `0f91a53d88aca6c1bbbae15aa5aaf270`, SHA-256 `30456a55b07fa3c69701fa76e4863ae27d245e80b54939225409829416f3a0c1`. The archived installed v3 DLL remains `656806f0dbae4b9aadf811f0dcdf249c`. Use only landed `bc-v3.json`, OBS 4, 56 features, frozen SHA-256 `d099e802f20f912c5af733c6a074bfaa6c4d2b0cb2799d07159205637ce1861c`.

## Isolation and stop conditions

Target: `$HOME/rig/eval-v4-isolated`. Its runtime tree matches `$HOME/rig/hlds` aside from excluded Steam staging/logs; no symlinks and none of the eight pinned files share an inode. It still contains its v3 DLL copy. Do not write to `$HOME/rig/hlds` or any Stage 1 rig. If approved, install only into this isolated target, use its own HOME and Steam client link pointing into it, and stop rather than borrowing the baseline profile if Steam fails to initialize. Verify baseline before and after, and verify isolated HLDS MD5 `53a8bd123a240cdde9242448d5bb199a`, candidate DLL and archived engine/client/map/NAV/profile/config pins before and after. Use one nice'd process, external 32-bit loader, loopback port 27116, `-nomaster` and private socket directories. Check for existing HLDS by executable name and command line before starting.

Apply these checks in order only after authorization:

1. Replay the committed 21-batch command stream unchanged and compare to both historical traces and the depot v3 trace in the archive. Require exact command, raw living frame/boundary, view, ordered event and terminal bytes; expected header delta only (`H 2 3 2` to `H 2 4 2`), T elimination at tick 101 and seven events. Predeclared corpse-only position/velocity/ground-contact drift is excluded only after death and with no gating divergence. Record first tick/seat/field.
2. Run all 17 native terrain cases. All scalar assertions and raw replies must match the fixture apart from the explicit header change. Preserve both originals.
3. Run bounded 800-command-tick native-spawn 6v6, bc-v3, temperature 1, match seed 1, cell 0, no smoke placement or other probe mode. Preserve the raw observations, envelope, event/outcome metadata and first divergence coordinates if any. Reconsume those exact observations with the shared policy and require identical action bytes on every decision. Independent live runs are not paired inputs.

Stop on any pin, process, mode, unexpected write, handshake, terrain, living-state, event, capture or replay failure. Keep both raw sides and report the first unexplained difference. No network-facing play, no state writes outside the command channel during play, no Stage 1 claim, and zero eval-hours. The only placement exception is the original two-seat smoke before tick 0.

### Exact scripted trace gate

Run `python3 rig-recipe/eval/compare-v4-preflight.py REFERENCE CANDIDATE --commands REFERENCE_COMMANDS CANDIDATE_COMMANDS` once for each of the three reference traces. This stricter comparator checks entire raw rows, including living `F`/`P`, `H`/`S`/`T`/`V`, events and terminal, with only exact OBS 3-to-4 header substitution and named both-dead kinematic fields allowed. Do not use the older repeat comparator as the pass gate. Run `python3 rig-recipe/eval/test-compare-v4-preflight.py` for offline controls. That test uses temporary synthetic header copies of committed v3 traces and injects living-frame and visibility differences; no native v4 output is implied.
