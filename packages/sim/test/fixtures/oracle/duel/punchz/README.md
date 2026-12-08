# punchz: vertical punch angle on usp headshots (DUZKICK-pinned stream)

Rig build (cs.so md5): **81f85cbc8a107103f8a9069ab219fbdb** (= 63c0203b + DUZ_OUTPZ env-gated trailing punchz col 37; bot.cpp only, print-only). Captures `pz2-*` are the recapture on this build with DUZ_OUTPZ=1. The earlier `pz-*` capture on 63c0203b (not committed) is superseded; cross-build proof below.

## Setup
- ent1 (T) shoots ent2 (CT), both given `weapon_usp` (knife kept, 3x of every ammo type). ent1 at (-2129.99, -987.99, -27.9688) yaw 0; ent2 at (-1929.99, ...) yaw 180, 193 u apart.
- Streams: `pz-s{0,1,12345}.in1.csv` = 6 aimed headshots (pitch -2.75, yaw 1.53, 5-row button holds; single-row presses get swallowed between weapon thinks), seed column 0/1/12345. `pz.in2.csv` = victim idle. Both clients msec 10.
- hp 9999/9999. Cells s0/s1/s12345: armor 0. Cell helm-s1: armor 100, helmet (DUZ_HELMET2=1).
- cellseed latches once from the first ent1 row seed >= 0.
- bot_add creation, AI skipped under DUZ_DUEL, no bot AI.

## MEASURED
- Head-shot kick law (player.cpp:731-746): punchangle.x = clamp(-0.5 * flDamage, -12); punchangle.z = flDamage * RANDOM_FLOAT(-1,1) clamped to [-9, 9]. Under DUZ_DUEL the draw is rig-pinned to duzSMf(1, k, cellseed) and logged by DUZKICK (`k, t, victim, draw, dmg, pz, cellseed`; dmg/pz are post-clamp).
- 20/20 DUZKICK lines across the four cells: draw == duzSMf(1, k, cellseed) and pz == clamp(dmg * draw, +/-9) within print precision. Recompute: `check-draws.py.txt` against the committed srv logs.
- Unclamped samples: s1 k3 draw 0.0184905 -> pz 2.29282394; s12345 k1 draw 0.0109379 -> pz 1.31254647. All other kicks clamp to pz +/-9 and px -12.
- Damage: usp headshot at 193 u: base 34 * 0.79^(193.8/500) = 31.07 trunc 31, head x4 -> 124 (DUZDMG dmg=124, hp 9999 -> 9875).
- Helmet cell (armor 100, helmet): armor gates kicks - zero kicks while armor > 0. Armor walk per hit: 100 -> 69 -> 38 -> 7 -> 0; kicks resume on hit 5. The transitional hit does dmg 110 (not 117): bullet-path armor depletion flNew = flDamage - 2*armorvalue (player.cpp:1261-1291, ARMOR_RATIO 0.5 / ARMOR_BONUS 0.5), distinct from the blast branch (player.cpp:994-1006, would give 117). Judge-accepted.

## Cross-build byte-identity (print-only proof for the 81f85cbc ratification)
DUZKICK/DUZHITF/DUZDMG lines (t stripped) and out-csv columns 1-36 of this recapture are byte-identical to the 63c0203b capture for all four cells, n=2 each. Column 37 (punchz) exists only under DUZ_OUTPZ=1; replay treats it as optional.

## Repeatability
n=2 per cell (r1/r2), byte-identical: out csvs excluding the time column, and DUZKICK/DUZHITF/DUZDMG event lines with t stripped (t is the acting client's grid clock; DUZSETUP/DUZSTART carry engine wall time and are not compared).

## Files
- `pz-s*.in1.csv`, `pz.in2.csv`: input streams (see the parent dir README for the row format).
- `pz2-<cell>-r{1,2}.out{1,2}.csv`: per-client output, 37 columns (col 37 = punchz).
- `pz2-<cell>-r{1,2}.srv.log.txt`: full server logs.
- `check-draws.py.txt`: draw/kick recompute used for the 20/20 check.
