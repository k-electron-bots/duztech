# Row 1.44: spawn data independent verification (2026-12-05)

Result: VERIFIED (data-identity), spawn origins AND angles, 38 of 38. Judge granted 2026-12-05.

## Source
- Reference map file: GameBanana mod 94361 (https://gamebanana.com/mods/94361), file `aim_duztec_bbd06.zip`, MD5 `82d3367a524a86ff01a9c204650784bf` (equals the MD5 recorded in ADR 0003; recomputed 2026-12-05 on a fresh download from https://gamebanana.com/dl/463217).
- Inside the zip: `aim_duztec.bsp`, 592,124 bytes, SHA-256 `4e949f6f122c0aa0253847631e22cc906f0b5ffce217580ef68bc9aea3fdc2fc`, BSP v30, entity lump (lump 0) 7,478 bytes.
- The BSP and the zip are NOT committed (CC BY-NC-ND 4.0). This record is what is committed.

## Method
A fresh entity-lump parser, a different code path from `tools/map-import/parse.py` (commit ec543ef): a character-by-character tokenizer over lump 0 that keeps every key/value pair in order, with no regex. Its output was diffed against `packages/sim/src/maps/arena-entities-full.json` and the spawn arrays in `arena-entities.json`.

## Results
- 88 entities in the zip's lump; 88 in arena-entities-full.json.
- 38 of 38 spawns (18 info_player_start, 20 info_player_deathmatch) identical in order on classname, origin and angles.
- Every spawn block has exactly the keys origin, angles, classname. No singular `angle` key exists anywhere in the lump. All 38 `angles` are "0 0 0" in the raw lump: the all-zero angles are the reference map's own data, not a parse.py extraction loss.
- `arena-entities.json`: spawnsA equals the info_player_start origins and spawnsB the info_player_deathmatch origins, exactly.
- 87 of 88 entities identical dict-for-dict. The sole difference: worldspawn `wad`, a 7-entry Windows wad path list in the zip, blanked to "" in the committed dump (no gameplay effect).
- Duplicate keys in the lump: only worldspawn `mapversion` and `classname`, with identical values, so no value collapses wrongly.
- Because the map's spawns all carry yaw 0, the facing a player gets at spawn comes from the engine/gamerules rule, not from varied map angles. Whether `spawnYawOf` matches that rule is row 1.123's check, not this row's.

## Not proved
- The private `arena.bsp` used by `tools/map-import` was not byte-compared to the zip's BSP (it is not in the workspace). Its byte-identity stays pending under the row 1.105 map-geometry lineage. The match of all 88 entities (87 exact plus the blanked wad) between the zip and the committed dump supports, but does not prove, that they are the same file. To close it: compare the private file's SHA-256 with the value above.
