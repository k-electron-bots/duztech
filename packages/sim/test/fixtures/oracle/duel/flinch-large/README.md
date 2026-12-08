# flinch-large: ShouldDoLargeFlinch cells (awp, m4a1) on a standing victim, plus the 10 ms mixed cell

Oracle: ReGameDLL source build on retail HLDS, aim_duztec. Setup: shooter ent 1 at x -2129.99 (200 u from the victim, same y), victim ent 2 usp, hp 9999, standing, idle, 10 ms rows. Fake clients made with bot_add, driven only by input streams, bot AI skipped under DUZ_DUEL. No bot AI. Victim armor 0, helmet none. Weapon state: m4a1 default (auto, unsilenced, 30 round clip as given), awp scope level 1 (IN_ATTACK2 once, fov 40 confirmed in out1 col fov), unscoped = not used. Generators: gen-lf.py.txt, run-lf.sh.txt, lf-an.py.txt, gen-fl2.py.txt, vf.py.txt. Seeds 1, 0, 12345; n=2 (r1, r2) per cell.

## Rig builds
- awp cells, f10-s0 mixed cell: cs.so f96da7b7c2440aa89ba7f433154e7e29 (unaffected by the kick change: no KickBack draw in these cells).
- m4a1 cells: cs.so 40fabb07f71f7e36040072e8a35aee2b (adds pinned KickBack draws, below). Earlier m4a1 captures on f96da7b7 and afba3c62 are SUPERSEDED and not committed.
- rig-duel.patch.txt regenerated with DUZ_DUCKLOG and the weapons.cpp change.

## Rig change: KickBack draws pinned (found by r1 vs r2 divergence)
CBasePlayerWeapon::KickBack (weapons.cpp:765, live under REGAMEDLL_ADD; 806 is the non-ADD branch, compiled out) flips m_iDirection with RANDOM_LONG(0, direction_change). On the old build the m4a1 cells differed between r1 and r2 from the 4th shot on (punchy -0.6247 vs 0.1953, then different hit groups). Under DUZ_DUEL the k-th draw is now UTIL_SharedRandomLong(0xD1000+k, 0, direction_change), logged as `DUZKB k= t= draw= range= weapon= site=`. 765 draws only when direction_change > 0. The counter k is per call site and does not depend on the seed, so the draws are the same list in every seed: m4a1 here draws 3,5,6,1 (range 7, weapon 22, site 765) in all three seeds, r1 and r2. DUZKB counts per cell: s1 4/4, s0 4/4, s12345 4/4 (r1/r2). Seeds still differ through the shot spread.

## Results (MEASURED; per-hit 16-tick tables in per-hit-16-ticks-r1.txt: victim seq, frame, velocity, origin per tick)
Repeatability n=2: events (t/eng/frame dropped) identical, out1 and out2 identical on common rows, in all cells; row counts can differ by wall-clock end.
- awp (scope 1, 115 damage, 2 shots per cell 2.0 s apart; seeds 1, 0, 12345): hit 1 hg2 (chest, seq 100), hit 2 hg1 (head, seq 100). Victim velocity x: 0 at the hit tick, 107.7120, 69.1670, 44.0336, 27.3832, 16.1682, 8.4794, 3.1052, then 0 (ticks +1..+8). Flinch seq held 6 ticks (+0..+5), seq 19 at +6, frames 0, 0, 76.76, 153.52, 230.39, 255.
- m4a1 (auto, 4 shots 90 ms apart, 32 damage): hit groups seed 1: 2,1,1,1; seed 0: 4,1,1,1 (hg4 = left arm, seq 99); seed 12345: 4,1 only. Each hit while the victim speed is below 300 adds the large-flinch impulse; see the per-hit table for the stacked velocities.
- Source gate for reference [R]: ShouldDoLargeFlinch player.cpp 9377 returns false when FL_DUCKING or for leg groups; the impulse needs speed < 300 (player.cpp ~1232-1255). Not tested here: crouching and moving victims (queued).
- Blind shot-line cell: lf-awp-duck400-s1 (attacker crouched, eye z -33.9688, range 400 u, seed 1, n=2). Hit 1 hg4 (seq 99), hit 2 hg1. Victim velocity 107.6031, 69.0941, 43.9840, 27.3489, 16.1443, 8.4624, 3.0929: about 0.1 u/s below the standing 200 u cell, which is the shot-line z effect. Flinch hold the same 6 ticks.

## f10-s0 (10 ms mixed burst: arm, head, arm)
Seed 0, aim arm offset (5.5, -12), glock18 burst, hits hg5, hg1, hg5 then 2 chest hits per cycle. Victim ticks: T seq 99 frame 0, T+10 seq 100 frame 0, T+20 99 0, T+30 99 0, T+40 99 76.76, T+50 153.52, T+60 230.39, T+70 255, T+80 seq 19. r1 = r2. Consistent with the restart rule in ../flinch-pose/README.md (restart iff the desired sequence differs).

## Limits (stated as limits, not findings)
- All 24 DUZKB lines in these cells are range=7, weapon=22, site=765 with draws 3,5,6,1 (the k-th draw depends only on k). The direction flip fires only on draw 0, so NO cell here exercises the flip. m4a1 recoil parity is therefore NOT closed by this PR: the flip path and the lateral_max clamp are unverified. A seed-dependent draw control (DUZ_KBSEED) and cells with a 0 at shot 2, a 0 at shot 5, and 20+ shot bursts are the next captures.
- Crouching-victim and moving-victim (speed above 300) cells, the KickBack uniformity run, and the RNG inventory are not done.
