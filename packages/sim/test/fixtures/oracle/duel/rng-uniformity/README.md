# rng-uniformity: DUZ_SMDUMP engine samples + uniformity battery (recipe v2, cs.so f338f774994dc9724980de59b3ecbf47)

Recipe v2 (judge-accepted pre-mix fix for the v1 shift flaw draw(c,tag,k)==draw(0,tag,k+c)):
state = mix(cellseed*0x9E3779B97F4A7C15 + tag*0xD1 + KBSEED*0xA24BAED4963EE407); draw k = mix(state + (k+1)*0x9E3779B97F4A7C15), standard splitmix64 finalizer. tag 1 = DUZKICK float in [-1,1) from the top 53 bits; tag 2 = DUZKB integer 0..range by modulo. Recipe v1 (no state pre-mix) is the recipe of the pre-fix fixtures (rng-pin sm-s1, sm-s257 natural draws, kb-flip burst natural draws, kick-draws csv); those stay valid as logged captures. No sim test may assert exact natural draw VALUES without naming the recipe version; DUZ_KBZERO-forced cells are insensitive.

smdump-1000x16.txt: DUZ_SMDUMP=1000 on the live binary, one boot: 16 cell seeds (0..15) x {tag 2 ranges 5,6,7,8,10 + tag 1 floats} x 1000 draws, k and draw per line, KBSEED=0. 96000 lines.

Battery (battery.py.txt, offline sampler of the documented recipe; numpy uint64 wrap-around is intentional):
- Three-way audit: the offline sampler reproduces all 96000 engine draws EXACTLY (0 mismatches). The judge re-runs his own sampler against the same dump.
- Per (tag, range, seed) chi2, 1000 draws, 80 integer tests: min p = 0.0218. Bar p > 0.01: PASS.
- DUZKICK float chi2 (10 bins, 16 seeds): min p = 0.0376. PASS.
- DUZKICK float KS per seed (16 tests): min p = 0.0011 (cellseed 4). FAILS the p > 0.01 bar on that one seed; family-wise, a min p of 0.0011 across 16 KS tests is about a 1.7% event under ideal randomness. Pooled-16 float chi2 p = 0.0397 (passes). Flagged for the judge.
- Pooled over 16 seeds (n = 16000 per range): p = 0.1977 (R5), 0.8902 (R6), 0.8860 (R7), 0.7641 (R8), 0.6597 (R10); all means within 3 sigma. PASS.
- Shift test, seeds 0..7 pairwise (28 pairs), lags 0..999, match-rate z vs Binomial(n, 1/(R+1)): max |z| = 4.37 (R5), 3.93 (R6), 4.01 (R7), 4.46 (R8), 4.45 (R10). CAVEAT: the same statistic on ideal uniform streams (20 trials) gives max |z| 3.96..5.02, all 20 above 3.9, so this per-(pair,lag) max-|z| is miscalibrated for the 3.9 bar; splitmix v2 sits at or below the ideal-RNG null. The v1 shift degeneracy IS fixed (0 shared draws between seed 0 and seed 1 streams, first 1000). Awaiting the judge's exact shift-test statistic; data and script are here for an instant re-run.
