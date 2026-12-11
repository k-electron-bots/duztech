# Glock18 core set (rows: glock damage, reload, accuracy), rig capture 2026-12-06

Rig: ReGameDLL (upstream 1f16a7f + rig patch incl. new DUZ_WSTATE) on retail HLDS, aim_duztec. Replay: `DUZ_GIVE='weapon_glock18,'` (comma form, all ammo), `DUZ_BOTSTOP=1`, `DUZ_TRACE=1`. Trace files are .txt (DUZBULLET lines from FireBullets3 plus DUZWSTATE).

## Weapon state (set explicitly, every capture)

`DUZ_WSTATE` pins `m_iWeaponState` every frame. `semi` = 0 (burst bit clear), `burst` = 2 (WPNSTATE_GLOCK18_BURST_MODE). The DUZWSTATE line at the top of each .trace.txt shows old/new. A second DUZWSTATE line near the end of two-bot runs (t~22.4) is the post-restart re-pin, see caveats. Silencer bit n/a (glock).

## Victim weapon / entities

Ladder captures are two-entity: ent 2 rows in the out CSV carry the wid column; the victim holds wid 16 (USP) = ref_aim_onehanded. Reload and accuracy captures are single-entity (no victim bot, so no round restart).

## Damage ladder (attacker pinned at (-1152,-896+d,-27.97) yaw -90, victim pinned at (-1152,-896,-27.97), one tap at row 341 of in.csv, pitch 0.33*512/d)

| capture          | traveled                 | hitgroup               | base | rangeMod             | dmg after range                       | victim hp               |
| ---------------- | ------------------------ | ---------------------- | ---- | -------------------- | ------------------------------------- | ----------------------- |
| ladder-64-semi   | 54.39                    | 2                      | 25   | 0.75                 | 24                                    | 76                      |
| ladder-128-semi  | 118.54                   | 2                      | 25   | 0.75                 | 23                                    | 77                      |
| ladder-256-semi  | 246.84                   | 2                      | 25   | 0.75                 | 21                                    | (hp pinned, trace only) |
| ladder-512-semi  | 502.79                   | 4                      | 25   | 0.75                 | 18                                    | (hp pinned, trace only) |
| ladder-128-burst | 119.12 / 119.20 / 119.20 | 2 / 4 / 4              | 25   | 0.75 then 0.90, 0.90 | 23 / 24 / 24                          | (hp pinned)             |
| ladder-512-burst | 504.99 then 624.08 x2    | 4 then 0 (wall, ent 0) | 25   | 0.75 then 0.90, 0.90 | 18 then 21, 21 (wall hits, no damage) | (hp pinned)             |

Model check: dmg = int(25 x rm^(traveled/500)) matches every bullet row: 24.2->24, 23.4->23, 21.7->21, 18.7->18; burst follow-ups 25 x 0.9^(119.2/500) = 24.4 -> 24. Burst mode: the first bullet goes through GLOCK18Fire (rangeMod 0.75); bullets 2 and 3 come from the burst follow-up path with rangeMod 0.9 (source: FireRemaining in dlls/weapons.cpp, FireBullets3 with 0.9 and spread 0.05). Three bullets on three consecutive frames (rows 340, 341, 342), clip -3, nextattack 0.49 after the first.

## Reload (single bot, one tap at row 341, reload press at row 400, in.csv btn 8192)

| capture                                                                                                                                                                                                | clip before               | reload press      | clip/reserve after           | press to clip change |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------- | ----------------- | ---------------------------- | -------------------- |
| reload-semi                                                                                                                                                                                            | 19 / 90                   | row 400, t=23.140 | 20 / 89 at row 620, t=25.406 | 221 frames, 2.266 s  |
| reload-burst                                                                                                                                                                                           | 17 / 90 (one burst fired) | row 400, t=22.944 | 20 / 87 at row 620, t=25.216 | 221 frames, 2.272 s  |
| The clip changes in one step at row 620 (no intermediate values). Rows 400-620 show nextattack column at -1.0 from row 454 (semi) / 489 (burst) on while the reload runs; canshoot stays 1 in the CSV. |

## Accuracy reads (single bot, taps at rows 341 + 25k, k=0..7, then one tap at row 691)

semi: acc (col 16) before each shot 0.90000 then after shots 1..8: 0.90000, 0.88124, 0.86189, 0.84256, 0.82323, 0.80386, 0.78390, 0.76480; the tap at row 691 (175 rows after the last shot) reads back at 0.90000 (recovered to the 0.9 cap). Step per shot at 25-row spacing is about 0.0187 to 0.0199.
burst: accuracy stays 0.90000 through all four bursts (rows 340, 415, 490, 690); burst fire does not move m_flAccuracy. Bursts that start while nextattack is still positive are refused (taps at 365..465 produced no extra burst), so the burst starts are 75 rows apart.

## Caveats

- Every two-entity run has the join-induced round restart ~0.2-0.3 s after the row-340 tap (the second bot joins, game commencing restart 3 s later): the weapon, state and positions are re-given by the engine afterwards and only the pre-restart shot is the measurement. Rows after ~row 362 of the ladder out CSVs are post-restart (victim hp back to 100, attacker unpinned). That is why reload and accuracy captures are single-bot.
- ladder-256/512 semi and both burst ladders used DUZ_V2_HP=100 (victim hp pinned), so their victim hp column is not a damage reading; damage there comes from the DUZBULLET line. ladder-64/128-semi ran without the hp pin and show hp 76/77.
- Absolute time (col 3) differs run to run.
