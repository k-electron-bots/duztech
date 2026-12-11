# Knife stab line-path characterization (rig capture 2026-12-06)

Rig: ReGameDLL source build (rig patch with DUZKNIFE trace) on retail HLDS, aim_duztec, DUZ_GIVE='weapon_knife,'. Weapon: knife (wid 29), secondary attack (btn 2048) at row 300, one stab per capture. Weapon state: not applicable (knife has no state bits; none pinned). Two-entity: the victim bot is pinned at (-1152,-896,-27.9688), view yaw 0 pitch 0, hp pinned 100 (DUZ_V2_HP), holding the default USP (wid 16, ref_aim_onehanded). The attacker is pinned at (-1152-dist,-896,-27.9688), yaw 0, view pitch as listed (+ is down). Stab fires before the join-induced round restart (~row 362). Raw: *.in.csv, *.out.csv, *.trace.txt (DUZKNIFE lines from wpn_knife.cpp Stab: LINE = the first line trace, FINAL = result after the hull fallback; frac is the trace fraction, hg the hitgroup, ent the hit entity index, 0 = world/none).

## Pitch sweep at 24u (dist 24)

| dist | pitch | LINE frac | LINE hg | LINE ent | FINAL frac | FINAL hg | FINAL ent |
| ---- | ----- | --------- | ------- | -------- | ---------- | -------- | --------- |
| 24   | -60   | 1.000     | 0       | 0        | 1.000      | 0        | 2         |
| 24   | -42   | 1.000     | 0       | 0        | 1.000      | 0        | 2         |
| 24   | -30   | 1.000     | 0       | 0        | 1.000      | 0        | 2         |
| 24   | -20   | 1.000     | 0       | 0        | 1.000      | 0        | 2         |
| 24   | -10   | 0.917     | 1       | 2        | 0.917      | 1        | 2         |
| 24   | 0     | 0.650     | 2       | 2        | 0.650      | 2        | 2         |
| 24   | 10    | 0.599     | 2       | 2        | 0.599      | 2        | 2         |
| 24   | 20    | 0.599     | 2       | 2        | 0.599      | 2        | 2         |
| 24   | 30    | 0.609     | 3       | 2        | 0.609      | 3        | 2         |
| 24   | 38    | 0.629     | 3       | 2        | 0.629      | 3        | 2         |
| 24   | 50    | 0.743     | 3       | 2        | 0.743      | 3        | 2         |
| 24   | 60    | 1.000     | 0       | 0        | 1.000      | 0        | 2         |

## Distance sweep

| dist | pitch | LINE frac | LINE hg | LINE ent | FINAL frac | FINAL hg | FINAL ent |
| ---- | ----- | --------- | ------- | -------- | ---------- | -------- | --------- |
| 16   | 0     | 0.400     | 2       | 2        | 0.400      | 2        | 2         |
| 20   | 0     | 0.525     | 2       | 2        | 0.525      | 2        | 2         |
| 28   | 0     | 0.775     | 2       | 2        | 0.775      | 2        | 2         |
| 32   | 0     | 0.900     | 2       | 2        | 0.900      | 2        | 2         |
| 36   | 0     | 1.000     | 0       | 0        | 0.124      | 0        | 2         |
| 20   | 20    | 0.489     | 2       | 2        | 0.489      | 2        | 2         |
| 28   | 20    | 0.718     | 3       | 2        | 0.718      | 3        | 2         |
| 32   | 20    | 0.835     | 3       | 2        | 0.835      | 3        | 2         |

## Reading

- At 24u the line hits the victim for pitch -10..50 (hg 1 at -10, hg 2 at 0..20, hg 3 at 30..50). Pitch <= -20 and 60 miss the line (frac 1.0, ent 0).
- The FINAL trace after the line miss reports ent 2 with frac 1.000 at pitch -20, -30, -42, -60, 60 (hull trace returns the victim entity); whether this deals damage must be read from the out CSV victim health, which is pinned at 100 here, so these captures do not measure damage.
- Distance at pitch 0: LINE frac 0.400 (16u), 0.525 (20), 0.650 (24), 0.775 (28), 0.900 (32), all hg 2. frac rises about 0.031 per 1u of distance (x32 reach = 1.0u per u). The reach interpretation is not verified here. At 36u the LINE misses (1.0) and the FINAL hull fallback hits at frac 0.124 (hg 0, ent 2).
- Pitch 20: 20u 0.489 hg2, 24u 0.599 hg2, 28u 0.718 hg3, 32u 0.835 hg3.
- Limits: single sample per cell, no yaw sweep, victim in ref_aim_onehanded as recorded in the out CSV only.

## Labels

- Geometry (LINE/FINAL frac, hitgroup, entity): VERIFIED, binary-logged DUZKNIFE trace from the ReGameDLL source build.
- Damage landing: OPEN. Victim hp was pinned at 100 in these captures, so no row here shows whether a stab damaged the victim. An unpinned rerun is queued.
- Yaw symmetry: ASSUMPTION. Every capture uses attacker yaw 0 with the victim at yaw 0; nothing here shows that results mirror for other yaws or victim body orientations.
