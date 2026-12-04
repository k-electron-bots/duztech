# #81 textures (PR B) r1 QA - reviewer evidence shots

Reviewer attachments from the #88 r1 review (2026-12-03), kept with the PR per
AGENTS.md. 1280x720 live-build renders by the reviewer.

- `reviewer-top_cmp-signed-predicate.png` - top-down courtyard, main (left) vs
  PR (right) at the r1 head: pixel-identical. The floor-grid shader test was
  `vDuzNormal.z > 0.7` on raw BSP winding with DoubleSide materials; AzGrass is
  153 up-wound vs 250 down-wound tris, so most floor tris never took the grid.
- `reviewer-top-absfix-experiment.png` - the reviewer's experiment with
  `abs(vDuzNormal.z) > 0.7`: the 64u checker appears. This is the fix shipped
  in the r1 commit (same predicate, plus the arena-data test that pins
  winding independence and the 719/1178 pre-fix split).
- `reviewer-flightE-zoom-gap.png` - flight E zoom showing the unbanded 16u
  riser at y=-128 spanning z32..48 (x[-1120,-1024] and x[-2560,-2464]): its
  centroid z=40 sat in the gap between the old south box (z<=32) and the
  north box (z>=48). Fixed by extending the south box to z<=48; the riser now
  bands (arena-data test: 74 tagged = 72 AzGrnd + 2 AzTrim, 16 riser levels).

## Post-fix shots

Karim-facing before/after live shots at the final r1 constants
(BAND_DARK 0.80 / BAND_RANGE 0.24) are taken at merge time, per the queue
note "show Karim-facing before/after screenshots when merged". The abs()
experiment shot above is the reviewer's own render of the fixed predicate;
the band-strength NIT only deepens the riser gradient ~20%.
