# Differential rig recipe

How to rebuild the retail-HLDS differential-testing rig used for the oracle captures
(rows referencing "the rig", "oracle captures", fixture CSVs). Retail binaries are
re-downloadable; nothing here is retail content.

## Components

1. **HLDS (retail dedicated server)**: install via steamcmd, app 90, Counter-Strike mod
   (`./steamcmd.sh +login anonymous +app_update 90 validate +quit`; the mod content is
   under `hlds/cstrike/`). Runs headless on 1 vCPU, no GPU.
2. **Source-built ReGameDLL** replaces the retail game DLL:
   - Clone ReGameDLL_CS, check out upstream commit `1f16a7f25c14225931f8df1abc51f68d18ded839`.
   - Apply `regamedll-rig.patch` (6 files, adds dlls/cbase.cpp DUZBULLET trace; `game_shared/bot/bot.cpp/.h`,
     `dlls/bot/cs_bot_init.cpp`, `cs_bot_manager.cpp`, `dlls/wpn_shared/wpn_knife.cpp`).
     The patch adds the DUZ_* replay/observation hooks; it changes no gameplay behavior.
   - Build 32-bit: `cmake -S . -B b` with the flags in `m32-flags.txt` (a 32-bit
     sysroot rooted at `~/m32`; an i386 debootstrap tree or extracted
     libc6-dev/libgcc-11-dev/libstdc++-11-dev :i386 packages work), then
     `make -C b -j8 regamedll`. Built with `-m32 -O3 -msse3`, no -ffast-math.
   - Install: `cp b/regamedll/cs.so ~/rig/hlds/cstrike/dlls/cs.so`.
3. **run.sh / run2.sh**: `run.sh IN.csv OUT.csv [map] [seconds]` boots hlds headless,
   adds bot(s), feeds the input CSV, records the output CSV to `DUZ_OUT`.
   `env.sh` exports the 32-bit library path used by both scripts.

## Input CSV (DUZ_IN), one row per engine frame

`fwd,side,up,btn,pitch,yaw,msec[,sel[,seed]]` - button bits are passed straight to
`botCmd.buttons` (IN_ATTACK=1, IN_ATTACK2=2048, IN_RELOAD=8192). Optional `sel`:
1/2/3 = knife/AK/AWP; >=10 indexes the DUZ_GIVE comma list. Engine frame is ~10.4 ms
regardless of host_framerate; cadence variation goes through the msec field.

## Output CSV (DUZ_OUT) columns (1-based)

1 row, 2 ent, 3 time, 4-6 origin, 7-9 velocity, 10 pitch, 11 yaw, 12 health,
13 armor, 14 flags, 15 msec, 16 accuracy, 17 shots, 18 clip, 19-20 punchangle,
21 weapon-id (29 knife, 17 glock, 18 awp), 22 nextattack, 23 buttons,
24 canshoot, 25 nextattack-player, 26 ammo.

## DUZ_* environment variables (bot.cpp hooks)

- `DUZ_IN` / `DUZ_OUT` / `DUZ_T0`: input/output CSV, replay start time.
- `DUZ_GIVE`: loadout. Single bare name needs the full entity name (`weapon_glock18`)
  and gets 762nato reserve only (AWP reload needs the comma form!). Comma form
  (`weapon_awp,`) also loads all ammo types. `session` = knife+AK+AWP loadout.
- `DUZ_SETPOS=x,y,z`: teleport the replay bot once at start.
- `DUZ_SETPOS_REL=dx,dy,dz`: place relative to the second bot.
- `DUZ_2BOTS=1`: add a second (passive) bot.
- `DUZ_V2_POS/DUZ_V2_YAW/DUZ_V2_PITCH`: pin the passive bot's origin/view every frame
  (uses UTIL_SetOrigin - direct pev->origin writes do not relink absmin/absmax and the
  victim becomes untraceable).
- `DUZ_V2_HP=n`: keep the passive bot's health at n (prevents round-end on kills, so
  damage runs can keep measuring after a kill).
- `DUZ_BOTSTOP=1`: bot_stop 1 (required for weapon captures; movement stays 0).
- `DUZ_KILL`, `DUZ_RESTART`: bot_kill / sv_restartround after spawn.
- `DUZ_FREEZE`, `DUZ_HFR`, `DUZ_AIR`: mp_freezetime, host_framerate, air-latch override.
- `DUZ_WSTATE=n`: pin the active weapon's m_iWeaponState to n every frame after the give (USP silencer bit 1, Glock18 burst bit 2; 0 = unsilenced/semi). Prints `DUZWSTATE t id old new` when the value changes. A round restart resets the weapon state to 0 and the pin re-applies on the next frame.
- `DUZ_TRACE=1` (knife): also prints one `DUZKNIFE2 <fn> LINE|FINAL` line after each knife trace with src, tr.vecEndPos, startsolid/allsolid, plane normal, attacker v_angle, and ent 2's origin, angles, v_angle, sequence, frame and gait yaw (m_flGaityaw).
- `DUZ_TRACE=1`: on attack frames prints to srv.log:
  - `DUZTRACE`/`DUZTRACEK`: 64u diagnostic line trace (plain / with FTRACE_KNIFE),
  - `DUZKNIFE <Swing|Stab> LINE/FINAL frac hg ent`: the knife's own line trace and
    final (post-hull-fallback) trace,
  - `DUZFOV t ent pevfov m_iFOV maxspeed`: on every fov change.
- `DUZ_NEEDS2` is BROKEN (replay never latches) - do not use.

## Ops gotchas

- `pkill -9 -f hlds_linux; sleep 2` before every run: a wedged hlds holds port 27015
  and silently kills later runs.
- A run is ~35-47 s wall. Drivers are resumable (grep result file, skip done names).
- Determinism: traces bit-identical across runs EXCEPT passive-bot idle-animation pose
  (RNG-chosen idle variants move the head box run to run; hull-band damage verdicts
  are pose-independent, grazing head hits are not).
- HL positive pitch = look DOWN. pev->angles = v_angle with x /= -3 on bots.
- Damage reads: victim hp column shows overkill negatives on death (e.g. -13 for a
  113-damage shot on a 100-hp victim).
- A knife swing's line trace runs with FTRACE_KNIFE and can miss grazing hits a plain
  trace catches; hull-fallback hits always pay generic (hg=0, x1).
- Give/deploy latch can land late (~2-4 s after replay start, varies run to run with
  server load). Fire presses before DefaultDeploy's 0.75 s gate clears are SILENTLY
  refused (btn column shows the press, shots stay 0, clip full, nextattack col still
  positive). Watch the nextattack column: press only after it goes negative, press at
  input row 340+ for safety, or hold attack through the gate-open window (semi-auto
  fires once per press, so a held stretch of btn=1 fires one shot the frame the gate
  opens). Observed 12-05 on the USP hitgroup/falloff captures (#388).

## Drivers

`drivers/`: input generators (`awpgen.py`, `meleegen.py`) and resumable capture
drivers (`awp-drive2.sh`, `melee-drive4.sh`) used for the December 2026 oracle sets.

## Rebuild notes (verified 2026-12-05 on a fresh box)

A fresh rebuild reproduced the committed zoomreload and zoomfire out CSVs in every column except
absolute time (col 3).

- 32-bit sysroot: fetch the jammy i386 debs (libc6, libc6-dev, libgcc-s1, libgcc-11-dev, libstdc++6,
  libstdc++-11-dev, libcurl4 and deps, zlib1g) from archive.ubuntu.com, `dpkg-deb -x` them into ~/m32.
  Then: symlink ~/m32/usr/lib32 -> lib/i386-linux-gnu, ~/m32/lib32 -> lib/i386-linux-gnu,
  ~/m32/usr/lib/gcc/x86_64-linux-gnu/11/32 -> ../../i686-linux-gnu/11, ~/m32/usr/include/x86_64-linux-gnu/c++/11/32
  -> the i386 c++ include dir (plus asm/bits/gnu/sys links next to it), rewrite absolute symlinks
  to ~/m32-relative targets, and rewrite libc.so (a linker script) to use ~/m32 absolute paths.
  Check with a 32-bit hello-world using m32-flags.txt.
- steamcmd: after a self-update it exits with code 42 to request a relaunch. Loop on 42 and call the
  32-bit loader directly (`~/m32/lib32/ld-linux.so.2 --library-path $L:linux32 linux32/steamcmd ...`);
  put libcurl.so (-> libcurl.so.4) in steamcmd/linux32. Copy ~/m32/lib/{linux32,public,package} into
  steamcmd/ if the bootstrap extracted there.
- `patchelf --set-interpreter ~/m32/lib32/ld-linux.so.2 hlds_linux` (pip install patchelf).
- ~/.steam/sdk32/steamclient.so -> ~/rig/hlds/steamclient.so, or hlds dies with "Unable to initialize Steam".
- Copy tools/regamedll-rig/BotProfile.db into cstrike/.
- Put `mp_freezetime 0` in cstrike/server.cfg. The command-line +mp_freezetime is ignored, so without
  this the replay latches during freeze time (maxspeed 1.0, every press refused).
- Map: aim_duztec.bsp from the zip at https://gamebanana.com/dl/463217 (md5 82d3367a524a86ff01a9c204650784bf)
  into cstrike/maps/.
- Debug output: DUZ_TRACE=1 also prints one `DUZBULLET` line per bullet segment from FireBullets3
  (distance, hitgroup, int damage after the range modifier, base damage, range modifier). The damage int truncates at every step, so 34 x 0.79^(d/500) is truncated before hitgroup multipliers.

## Bone dump hooks (live pose probes)
- `DUZ_BONEDUMP=N`: the passive victim (ent != 1) prints `DUZBONEHDR` (t, seq, gaitseq, frame, blend0/1, ctl, org, ang) + 53 `DUZBONE` origins every N frames. N must be >= 1 (0 divides by zero and crashes the server).
- `DUZ_BONEDUMP1=N`: the replay bot (ent 1) prints `DUZBONEHDR1` (adds gaitframe, gaityaw, m_flYaw/m_flPitch, velocity, view angles, fwd/side) + 53 `DUZBONE1` origins. Used with scripted movement (see runw.sh in the live-pose fixtures) for walking/moving probes.
- Analysis: tools/mdl/live_pose.py (pose function), live_pose_gate.py (41 stab cells), live_pose_walkfit.py (moving dumps).
