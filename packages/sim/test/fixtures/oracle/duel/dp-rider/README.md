# dp-rider: mover standing on a standing / ducked player, rest height (2026-12-08, cs.so 8d4c461eb157adbb7efec86fad23b69d)

Rig: ReGameDLL source build on retail HLDS, map aim_duztec, stream-driven fake clients. bot_add creation, AI skipped under DUZ_DUEL, no bot AI. Weapon state set and recorded (DUZSETUP lines): both clients `weapon_usp`.

Setup (env, same both cells): DUZ_POS1=-1929.99,-987.99,172.0312 (rider, ent1, yaw 0, hp 9999) falls onto DUZ_POS2=-1929.99,-987.99,-27.9688 (base, ent2, yaw 180, hp 100). Streams: `dp.in1.csv` (all-zero, rider idle), `dp-stand.in2.csv` (base idle) / `dp-duck.in2.csv` (base holds btn 4 = duck from row 0). Map arg `aim_duztec`, pinned grid clock default 200.

MEASURED (row 299, rest state), n=2 each, per-run values identical (r1 == r2):

| cell | rider oz | base oz | dz | base flags |
|---|---|---|---|---|
| dp-stand r1 / r2 | 44.0624 / 44.0624 | -27.9688 / -27.9688 | 72.0312 / 72.0312 | 8712 |
| dp-duck r1 / r2 | 22.0624 / 22.0624 | -45.9688 / -45.9688 | 68.0312 / 68.0312 | 25096 |

dz = base standing half-height 36 + rider half-height 36 + DIST_EPSILON 0.03125 (72.03125); ducked base top is 32 above its origin, so dz = 32 + 36 + 0.03125 (68.03125). DIST_EPSILON = 0.03125 is the rest gap, stated here as the value the engine produces (csv prints 4 decimals; the printed values sit 0.0001 under 44.0625 and 22.0625, float representation). This is the mover-side rest height only; it exercises no penetration, containment or damage path.

Repeatability: out1/out2 compared r1 vs r2 excluding the time column: byte-identical on all common rows (out row counts drift with wall clock between reruns, so compare common rows). Limits: two cells, one map position, standing rider only; no manifest rows; patch is the committed `rig-duel.patch.txt` (8d4c461e), nothing new.
