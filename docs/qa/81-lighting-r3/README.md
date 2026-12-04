# #81 lighting QA shots, r3 (65-degree sun, coplanar-tie bias fix)

Code head for every shot here: 12d5641 (sun (1,0,-2.14) ~65 degrees, ambient
0.32, SHADOW_BIAS -0.002). Evidence/doc commits on top do not change the
bundle. 1280x720 scene renders (buildMap + addLights, the game's own code
path), on = shadows at low quality, off = shadows disabled.

## What r3 fixed

The r2 evidence left large floor regions uniformly dark. Root cause, found by
a per-texture castShadow bisect: the -2AzDirt texture carries polys at exactly
z=224, coplanar underneath the plateau deck. Invisible in the beauty pass, but
they tie the deck in the shadow-depth pass and at the 65-degree sun the buried
sheet wins the tie, phantom-shadowing the plateau and (same mechanism) the
courtyard grass. Rays from the floor toward the sun miss them because the ray
starts above the coplanar sheet. Fix: SHADOW_BIAS -0.0005 -> -0.002 (~4 world
units over the shadow-camera range). Sweep: -0.001 plateau still dark
(top-down mean luma 69.4), -0.002 lit (125.1) with object shadows intact.

## Measured numbers (post-fix, these shots)

- Spawn A courtyard grass: lit 158.1 vs statue-shadow 67.8 luma (2.33x;
  readable with ambient 0.32). Same spot with shadows off reads 123.1.
- Sandbag emplacement (west, x[-2456,-2416] y[416,648]) at player height:
  shadow strip 50.2 vs lit plateau 113.6 luma (2.26x); off reads 95.1/117.7.
- Tread/riser contrast at spawn A: sunlit treads 119.2 with shadows on AND
  off (orientation-lit, unaffected by the shadow map); base risers 68.3 on vs
  123.1 off, so the tread/riser ratio is 1.75 on vs 0.97 off. **RETRACTED
  (r4)**: the risers are sun-facing vertical faces, and the 68.3-on reading
  was the normalBias self-shadow artifact, not a real lighting effect. With
  normalBias 0 (r4) the same risers read 119.2 on AND off. The 1.75 figure
  measured the bug, not a cue. Spawn B profiles are identical on/off
  (treads 119.2).

## Shot inventory (same-camera on/off pairs, player eye height = feet + 53)

- `spawnA-postbias-{on,off}.png` - CT spawn A, facing the north flight:
  lit grass, statue+stair shadows on the grass, sunlit treads.
- `spawnB-postbias-{on,off}.png` - CT spawn B, same flight.
- `statue-postbias-{on,off}.png` - the courtyard statue at player height.
- `sandbag-postbias-{on,off}.png` - west sandbag emplacement from the east:
  its shadow strip reads on the lit plateau ground toward the camera.
- `stairs-statue-west_{on,off}.png`, `midfloor-north_{on,off}.png` - earlier
  r3 pairs (pre-bias); kept for the record, superseded by the postbias set.

## Caveats

- Absolute luma values do not reproduce across machines/builds (r4 measured
  the same scenes a few points off); RATIOS and on/off equality reproduce.
  Treat every absolute number here as this-machine evidence only.
- All renders are headless SwiftShader (CPU rasterizer), not a real GPU.
  Shadow-map performance on real hardware is unverified; the half-rate shadow
  update and 2048/4096 map sizes are unchanged from r2.
- No bot/player avatar in these renders; the avatar shadow wiring
  (castShadow on avatar meshes) is pinned by test, not shown here.
