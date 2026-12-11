# Knife stab damage landing, victim hp NOT pinned (rig capture 2026-12-06)

Same rig, setup and geometry as stab-linepath.md (attack2 at row 300, attacker pinned at 1152+dist west of the victim, attacker yaw 0, victim pinned at (-1152,-896,-27.9688) yaw 0 pitch 0), with DUZ_V2_HP removed so the victim's hp column (ent 2, col 12) is a real reading. Knife wid 29, no weapon state bits. Victim holds the default USP (wid 16). Files: unp-*.in.csv, .out.csv, .trace.txt. The join-induced round restart at about row 362 resets hp to 100; only rows 290-361 are a reading.

| capture              | LINE (frac/hg/ent) | FINAL (frac/hg/ent) | victim hp row 299 | hp from row 300 | damage landed                                                                             |
| -------------------- | ------------------ | ------------------- | ----------------- | --------------- | ----------------------------------------------------------------------------------------- |
| unp-d24-p0 (control) | 0.650 / 2 / 2      | 0.650 / 2 / 2       | 100               | -95             | yes, 195 (65 x 3, the backstab multiplier; the victim faces the same way as the attacker) |
| unp-d36-p0           | 1.000 / 0 / 0      | 0.124 / 0 / 2       | 100               | -95             | yes, 195 via the hull fallback                                                            |
| unp-d24-p-20         | 1.000 / 0 / 0      | 1.000 / 0 / 2       | 100               | 100             | no                                                                                        |
| unp-d24-p-30         | 1.000 / 0 / 0      | 1.000 / 0 / 2       | 100               | 100             | no                                                                                        |
| unp-d24-p-42         | 1.000 / 0 / 0      | 1.000 / 0 / 2       | 100               | 100             | no                                                                                        |
| unp-d24-p-60         | 1.000 / 0 / 0      | 1.000 / 0 / 2       | 100               | 100             | no                                                                                        |
| unp-d24-p60          | 1.000 / 0 / 0      | 1.000 / 0 / 2       | 100               | 100             | no                                                                                        |

## Reading

- FINAL ent 2 with frac 1.000 does not deal damage (5 of 5 cells). Only a FINAL with frac < 1.0 deals damage.
- The hull fallback at 36u (LINE miss, FINAL frac 0.124) does deal damage: 195, same as the line hit. So the effective stab reach at pitch 0 is at least 36u under the hull fallback, longer than the line's 32u.
- Damage 195 is the backstab multiplier; the victim body yaw equals the attacker yaw. A non-backstab stab (65) is not measured here.
- Limits: single sample per cell; yaw symmetry is an assumption (attacker yaw 0 only). The 36u reading is one distance, not a reach limit sweep.
