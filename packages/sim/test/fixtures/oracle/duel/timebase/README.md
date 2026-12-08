# timebase: DUZ_TIMEBASE rig clock base

bot_add creation, AI skipped under DUZ_DUEL, no bot AI. Cell: m4a1 flinch-large (W=m4a1 SX=-2129.99, run-lf.sh 1 10), seed 1, 10 ms rows, 461 out1 rows, 8 DUZFB, n=2 per base.

DUZ_TIMEBASE=<t0> sets the pinned grid clock origin (default 200.0). Bug found and fixed in the same change: the first implementation set g_duzT at the top of DuzDuelExec but DUZSTART then reset it to 200.0, so the first "shifted" pair (never kept) had no effect. DUZSTART now reads the base. Verified: out1 row 0 time = 20.6100 under DUZ_TIMEBASE=20.60 (200.0100 default).

MEASURED: tb200 r1/r2 and tbs2060 r1/r2: each pair byte-identical in out1 (and out2). tb200 vs tbs2060: every out1/out2 column except `time` is byte-identical over all 460 rows (acc, shots, clip, button, nextprimary, nextattack, punch, health, flags, wstate); DUZFB lines identical with t stripped (md5 8a8e604e8a0d0282fdb30bd4351d0872 for both). Decay-step placement does not move with the time base at 20.60 vs 200.00. Only n=2 per base and one shifted base (20.60); 1000.03 NOT run. tb200 files were captured on an earlier cs.so build (ebd10b0c, DUZ_TIMEBASE inert); base 200 is the default, so they are the default-clock baseline.
