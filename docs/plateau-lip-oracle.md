# z=224 plateau lip: oracle map vs replica

Facts measured on the rig (aim_duztec.bsp, `~/rig/hlds/cstrike/maps/aim_duztec.bsp`, BSP v30) and read from the BSP with `tools/map/bsp_hull.py` (clipnode hull 1, the standing player hull, origin = hull centre). Comparison: `tools/map/lip_compare.py`.

## What the oracle map has at and below the lip
- Entities: worldspawn, 32 armoury_entity, 20 info_player_deathmatch, 18 info_player_start, 16 infodecal, 1 light_environment. No trigger_hurt, no func_* / clip / nodraw entities, no player-clip brush entities, one brush model (model 0). So there is no kill trigger, no ledge guard and no invisible wall around the plateau beyond the world geometry.
- World bounds (model 0): mins (-3088, -1344, -389), maxs (-488, 1152, 449).
- Plateau: walkable (origin) region with top floor z=224 (feet) spans x -2696..-872, y -1016..904 on a 32u grid (1546 cells).
- Around the plateau, the neighbouring walkable floor (feet z): -64 (163 cells: the pit; origin z = -28, the usual spawn z -27.97 is this floor), 320 (88), -256 (14), 192 (6), 304 (4), 224+320 stacked (2); and NO floor in 138 neighbour cells: west edge x=-2728 (33 cells), east edge x=-872/-840 (61 cells), south edge y=-1048 (44 cells). In those cells the hull-1 column is empty from the skybox ceiling (origin z ~404) down, the contents below about z=-350 are SKY (-6), which does not block movement. There is no floor slab.
- Measured fall (rig, `oracle/plateau-lip/lip-void-west`): bot teleported to (-2728, -216, z=300), zero input, 2400 rows (24 s of game time at 0.01): vz -8 at row 0, -808 at row 100, reaches terminal -2000 at about row 250, z keeps falling linearly (-3220 at row 300, -17220 at row 1000, -45200 at row 2399), health stays 100, flags 8200 (never on ground), no kill, no respawn, no teleport, no world-bounds removal. The server log shows only Round_Draw / Round_End (a lone bot).

## Replica map
- The replica movement uses the real BSP hulls (`loadArena`, `bsp.hulls[1]`), so the player-movement geometry is the oracle's. The separate arena-boxes.json approximation was compared too (replica boxes expanded by the 16u hull half-width):
  - top-floor lists differ in only 33 of 6396 cells (32u grid over the whole map); plateau cell sets differ in 12 of ~1540.
  - 38,655 solid-occupancy probes around the plateau (z 262..360 origin): 25 mismatches, all box-extra-solid at y=399 (x -1073..-961), a thin slope edge next to the box [-1120, 414.39, 224, -1032, 430.39, 304]; no probe where the BSP is solid and the boxes are not. Not a lip defect.
  - 2750 cells have no floor in both models (void below); the 138 plateau-neighbour void cells are the same in both.
- Replica fall-out behaviour is therefore the oracle's: stepping off a void lip is free-fall with no floor, no kill and no respawn (the replica's `z -30726` seed matches the oracle rig falling past -45000 without a kill). The replica map is not unfaithful at the lip; the lip is open to void on the west, east and south edges in the real map too.
- Implication: the fix has to be bot-side (do not step/hop off a lip; the existing jumpRingClear / hopSafe gates) or a deliberate fall-out ruling (kill/respawn floor), because the oracle has none to copy.
