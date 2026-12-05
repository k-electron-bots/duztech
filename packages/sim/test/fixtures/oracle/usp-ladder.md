# USP range-falloff ladder (row 1.80), rig capture 2026-12-05

Setup: attacker pinned at (-1152, -896+d, -27.97) facing yaw -90 (north-south clean lane), passive
victim pinned at (-1152,-896,-27.97), USP via DUZ_GIVE comma form, bot_stop, one tap at row 340,
pitch scaled 0.33*512/d. Each .trace.txt has the DUZBULLET line from FireBullets3 (rig patch):
real traveled distance, hitgroup, int damage after the range modifier, base damage, range modifier.

| d (setup) | traveled | hitgroup                   | base | dmg after range | victim hp |
| --------- | -------- | -------------------------- | ---- | --------------- | --------- |
| 64        | 54.41    | 2 chest                    | 30   | 29              | 71        |
| 128       | 118.60   | 2                          | 30   | 28              | 72        |
| 192       | 182.61   | 2                          | 34   | 31              | 69        |
| 256       | 246.72   | 2                          | 34   | 30              | 70        |
| 320       | 310.84   | 2                          | 34   | 29              | 71        |
| 384       | 374.96   | 2                          | 34   | 28              | 72        |
| 448       | 439.00   | 4 (arm/leg group, x1 here) | 34   | 27              | 73        |
| 512       | 503.20   | 4                          | 30   | 23              | 77        |

Model check: int(base x 0.79^(traveled/500)) matches all 8 rows (range modifier 0.79 CONFIRMED, truncated to int
at the range step, before hitgroup multipliers). Traveled distance is shorter than the setup distance (~10u
muzzle/hull offset), so a ladder labelled by setup distance sits ~10u early.

Base alternates between 34 and 30 between runs: 30 is USP_DAMAGE_SIL (silenced). The silencer state at
capture time is not set by the harness (not controlled; the rows with base 30 are silenced shots). This
explains the earlier 256u = 26 result in the 12-05 usp-fall captures: silenced 30 x 0.79^(0.5) = 26.7 -> 26,
not a wrong rangeMod. The 512u = 26 point there was unsilenced (34 x 0.79^1.0 = 26.9 -> 26).
Hitgroup 4 on the last two rows is the group id printed by the engine; the damage line is pre-multiplier.

Weapon state: the silencer state was NOT set or recorded by the harness for these captures (row base
30 = silenced, 34 = unsilenced, read from the DUZBULLET base field). Retro-check with a pinned-state capture is queued.
Note: trace files use the .txt extension because *.log is gitignored in this repo.
