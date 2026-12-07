# Row 1.223 nav components: characterization scratch (not part of the test suite)

- navparse-check.py.txt: independent Python parse of aim_duztec.nav (v5), checks 131 areas and the exact file length; prints cross-area connections with gaps.
- map-sim-nodes-to-areas.scratch.ts.txt: vitest scratch that maps the sim's 3233 nav nodes to .nav areas (xy rectangle, feet z), prints unmapped count (305 farther than 20 u, max 320 u), component sizes and the 6 cross-component sim edges (south rim, z 224, near (-1775,-1015)). Needs the components json as zz-areas.json (areas with id, lo, hi, c).
- strip-trace.scratch.ts.txt: BSP trace showing a walkable z 224 rim at y -1027..-995 spanning x -1850..-1700, not in the .nav.
- Oracle check: 0 of 24498 DUZJ samples in the fixtures sit on that strip (x -1900..-1650, y < -985, z > 100).
