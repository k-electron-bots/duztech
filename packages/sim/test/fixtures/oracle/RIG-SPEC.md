# Oracle rig spec and determinism check (2026-12-04)

Hardware: 1 vCPU (AMD EPYC 9655, 1 thread/core), 2 GB RAM, no GPU, no /dev/dri, no display. The oracle is the dedicated server (HLDS + source-built ReGameDLL .so) running headless. No rendering or GPU code is on the path, so a GPU cannot affect traces.

Build: ReGameDLL Release, -m32 -O3 -msse3 -mtune=generic, no -ffast-math, CMake defaults (no -mfpmath override). Not a bit-for-bit stock release binary; same source (FIXES+ADD) and compiler family flags as upstream CMake.

Clock: engine runs host_framerate 0.01 (fixed simulated 10 ms step, not wall clock). Bot commands are replayed one per server frame.

Determinism: same scenario (2500 frames x 2 players, AK buy path, no restart) run 3 times, third under 3 busy-loop CPU hogs on the single core. After ignoring absolute `time` (differs by session start) and the passive CT bot's own yaw (its AI turns it, never replayed), all 5000 rows x all columns identical across 3 runs. The replayed bot's rows are bit-identical including time deltas.

Caveat: passive bot AI yaw is nondeterministic; do not compare it. Browser/render captures are not part of this rig.
