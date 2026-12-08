# aim-duztec-entlump: byte-level entity-lump parse of the arena .bsp loaded on the rig (2026-12-08)

Question (judge, via main 2:47 AM): is the aim_duztec import verbatim, i.e. 88 entities and no brush models (`"model" "*N"`)? Answer: MEASURED, yes.

- `bsp_entlump.py.txt`: stdlib-only parse of the BSP v30 header, lump 0 (entities) and lump 14 (models). Run: `python3 bsp_entlump.py aim_duztec.bsp`.
- `entlump.out.txt`: its output. `entlump-text.txt`: the raw entity lump text exactly as stored in the .bsp (the two `mapversion` keys on worldspawn are in the file as shipped, not a parse artifact).
- .bsp identity: `aim_duztec.bsp` md5 `d7acceed15d31d80285eb400c5ebc435`, 592124 bytes, BSP version 30. The same md5 was read from all four rig copies (hlds cstrike/maps, hr cstrike/maps, backup, staging). The .bsp itself is NOT committed.
- Result: 88 entities = 32 armoury_entity, 20 info_player_deathmatch, 18 info_player_start, 16 infodecal, 1 light_environment, 1 worldspawn. Entities with `model *N`: 0. Models lump holds 1 entry (worldspawn model 0), so zero submodels.
- Scope: this is a byte-level parse, not a server-side dump (judge ruled byte-parse sufficient, no patch exception). It proves the file's entity set; it does not by itself prove what the engine spawned. Runtime-spawned rig entities (DUZ_BRUSH, ent 137 `duz_brush`) are not in the .bsp and are documented in `../containment-cell/`.

Counting note: the worldspawn block carries duplicate `"classname"` and `"mapversion"` keys in the ORIGINAL lump (as shipped in the .bsp). A naive `grep -c '"classname"'` on `entlump-text.txt` therefore returns 89 lines. The correct entity count is 88 `{ ... }` blocks, which is what `bsp_entlump.py.txt` counts (one classname per block, the histogram sums to 88).
