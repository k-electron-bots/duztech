# USP silencer toggle: fire-blocked duration (oracle rig)

> Self-proving build flags: /tmp/rgd/b/regamedll/CMakeFiles/regamedll.dir/flags.make CXX_DEFINES contains `-DREGAMEDLL_ADD -DREGAMEDLL_API -DREGAMEDLL_FIXES` (rig cs.so is copied from that build dir).

Question (#512): after the silencer toggle (IN_ATTACK2) on a USP, how long is the primary attack blocked? Source constants (regamedll/dlls/weapons.h:517-522): USP_ADJUST_SIL_TIME = 3.13 under REGAMEDLL_FIXES, 3.0 otherwise. CUSP::SecondaryAttack sets m_flNextSecondaryAttack = m_flTimeWeaponIdle = now + T and m_flNextPrimaryAttack = GetNextAttackDelay(T).

## Build flags (evidence)
- /tmp/rgd/b/regamedll/CMakeFiles/regamedll.dir/flags.make CXX_DEFINES contains: -DREGAMEDLL_ADD -DREGAMEDLL_API -DREGAMEDLL_FIXES  (the rig cs.so, md5 prefix a97b3a691a3d, is copied from this build dir).
- The regamedll/CMakeLists.txt option list names REGAMEDLL_FIXES, REGAMEDLL_API, REGAMEDLL_ADD (lines ~375-377).
- Behavioural confirmation below: the delay is the FIXES value.

## Capture
oracle/usp-silencer/usp-sil2.{in.csv,out.csv,trace.txt} (trace.txt = the server's DUZ* lines from the same run; the toggle row and nextattack readout are in out.csv rows 299-300), runsil.sh (1 bot, no victim; weapon_usp via DUZ_GIVE, sel=10; wid 16 clip 12; idle 300 rows so the deploy delay has expired; row 300 = single IN_ATTACK2 tick; rows 301.. alternate IN_ATTACK press/release because the USP is semi-auto). Analyzer: silan.py (usage: silan.py out.csv 300).

## Result
- out.csv column nextattack (m_flNextPrimaryAttack - time) is -1.0 at row 299, then 3.12 at row 300 and counts down 0.01 per tick (3.11, 3.10, ...). The set value is 3.13 s (3.12 plus the one tick that elapsed before the log). The stock constant would show 2.99 at row 300. So the rig runs REGAMEDLL_FIXES: 3.13 s.
- nextattack reaches 0.00 at row 612, i.e. 312 ticks (3.12 s) after row 300, 3.13 s after the toggle tick. Row 612 is the last blocked row (value 0.0000 is not < 0).
- First shot (clip 12 -> 11, shots 1) is logged at row 615 (time column 25.0660). That is 315 rows = 3.15 s of game time (0.01 s/tick, host_framerate 0.01) after the toggle row. The extra 0.02 s over 3.13 is press cadence (alternating press/release) plus the one-tick log lag; the per-row log time column drifts (~0.0103 s per row, wall clock), so use ticks: elapsed by the log time column = 3.2565 s from the previous toggle tick, which is wall-clock drift, not game time.
- Expected 3.0 s (stock) vs 3.13 s (FIXES): measured 3.13 s (nextattack set value). Silencer toggle fire block = 3.13 s.
