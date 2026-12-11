# Knife stab: front-stab anchor and reach limit (rig capture 2026-12-06)

Same rig and setup as stab-damage-unpinned.md (victim hp not pinned, attacker yaw 0 pitch 0, attack2 at row 300, knife wid 29, victim holds USP wid 16, no weapon state bits). Victim yaw is 0 unless the capture name starts y180 (victim view yaw 180, DUZ_V2_YAW; body yaw not separately recorded). hp read from ent 2 col 12 rows 290-361 (before the join restart at about row 362).

| capture     | dist | victim yaw | LINE frac/hg/ent | FINAL frac/hg/ent | hp after | damage                        |
| ----------- | ---- | ---------- | ---------------- | ----------------- | -------- | ----------------------------- |
| y180-d24-p0 | 24   | 180        | 1.000 / 5 / 2    | 1.000 / 0 / 2     | 100      | none                          |
| y180-d36-p0 | 36   | 180        | 0.280 / 5 / 2    | 0.280 / 5 / 2     | 35       | 65 (front stab, line hit hg5) |
| unp-d40-p0  | 40   | 0          | 1.000 / 0 / 0    | 0.249 / 0 / 2     | -95      | 195                           |
| unp-d44-p0  | 44   | 0          | 1.000 / 0 / 0    | 0.374 / 0 / 2     | -95      | 195                           |
| unp-d48-p0  | 48   | 0          | 1.000 / 0 / 0    | 0.499 / 0 / 2     | -95      | 195                           |
| unp-d56-p0  | 56   | 0          | 1.000 / 0 / 0    | 0.749 / 0 / 2     | -95      | 195                           |
| unp-d60-p0  | 60   | 0          | 1.000 / 0 / 0    | 0.874 / 0 / 2     | -95      | 195                           |
| unp-d64-p0  | 64   | 0          | 1.000 / 0 / 0    | 0.999 / 0 / 2     | -95      | 195                           |
| unp-d68-p0  | 68   | 0          | 1.000 / 0 / 0    | 1.000 / 0 / -1    | 100      | none                          |

(Rows 60, 64, 68 are extra cells beyond the ordered 40/44/48/56, run to find where the reach ends.)

## Reading

- Front stab is 65 (hp 100 to 35, one sample at 36u, yaw 180). With victim yaw 0 the same swing is 195 (backstab x3). Damage landing still tracks FINAL frac < 1.0.
- y180-d24-p0 is a non-contact: LINE reports ent 2 hg 5 at frac 1.000 and FINAL ent 2 frac 1.000, and no damage lands. The same rule as the earlier cells: ent 2 at frac 1.0 is not a hit. Not explained here (LINE frac 1.0 with an entity is odd); it is logged raw.
- Fallback hull trace frac grows linearly with distance: 0.124 (36), 0.249 (40), 0.374 (44), 0.499 (48), 0.749 (56), 0.874 (60), 0.999 (64), fits frac = (d - 32) / 32. So the hull fallback reaches the victim out to 64u at pitch 0, victim yaw 0; at 68u it misses (ent -1, frac 1.0, no damage). The reach limit lies between 64u and 68u (one sample each, finer limit not measured).
- Limits: single sample per cell; the y180 anchor is two cells; yaw symmetry for the attacker is still an assumption.
