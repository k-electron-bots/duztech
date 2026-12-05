# #81 lighting QA shots, r4 (normalBias 0: sun-facing walls lit)

Code head for every shot here: the r4 fix commit (SHADOW_NORMAL_BIAS 3 -> 0,
SHADOW_BIAS unchanged at -0.002). 1280x720 scene renders (buildMap +
addLights, the game's own code path), on = shadows at low quality, off =
shadows disabled.

## What r4 fixed

The r4 reviewer found that with shadows ON, every sun-facing (west-facing)
vertical face rendered fully shadowed (ambient only) though it is lit with
shadows off. Not a real cast shadow: normalBias shifts the shadow-depth
sample along the surface normal, and at normalBias 3 every sun-facing face
fails its own depth test. Reviewer-measured on the live build: 17.7% of
pixels wrongly darkened on the A/E strip and the spawn-A pano, 3.3% after
the fix, with no peter-panning. Faint acne remains at low on
grazing grey faces (#85 r5 NIT), and one phantom floor band near T spawn is
under investigation (r5 S2) - so 'no acne / no phantom' is aspirational, not
measured-clean.

Ruling: normalBias 0 with the same bias -0.002 (the bias term alone carries
the acne load). material.shadowSide=FrontSide was the accepted alternative;
normalBias 0 is the smaller change and reproduces the reviewer's numbers.

## Measured numbers (post-fix, these shots)

- Spawn-A stair risers (sun-facing vertical faces, the exact failing case):
  119.2 luma with shadows ON vs 119.2 OFF - identical, i.e. fully lit. At
  r3 (normalBias 3) the same risers read 68.3 ON vs 123.1 OFF: the r3
  "tread/riser contrast 1.75 with shadows on" claim measured this artifact
  and is RETRACTED (see the r3 README). Treads read 119.2 both ways.
- Sandbag emplacement shadow strip: 50.2 ON vs 95.1 OFF, lit plateau 121.8
  both ways - the real cast shadow survives at full strength.
- Plateau deck top-down samples (the r3 phantom-shadow regression watch):
  123.6 ON vs 123.6 OFF at all three deck points - the coplanar-tie fix
  (SHADOW_BIAS -0.002) still holds at normalBias 0.
- Visual (panoW pair): the west boundary wall and stair risers are lit
  identically ON/OFF; a real shadow band hugs the wall base (attached, no
  peter-panning); acne: none measured on these shots, faint acne does show at
  low on grazing grey faces (#85 r5 NIT).

## Honest statement for sun-facing walls

With shadows on, sun-facing (west-facing) walls are now lit like any other
sunlit surface - measured identical to shadows-off at the sampled faces,
consistent with the reviewer's "lit ~2x ambient" reading on the strip.
Shadowed floors/walls sit at the ambient floor (~2.3x below lit grass at
these samples). The tread/riser readability cue no longer comes from
lighting at all; per the r4 ruling it must be deliberate, via the textures
PR (#88) or a material orientation rule.

## Shot inventory (same-camera on/off pairs, player eye height = feet + 53)

- `pano{N,E,S,W}-r4-{on,off}.png` - spawn-A pano at eye height; panoW faces
  the sun-facing west wall and stairs.
- `spawnA-r4-{on,off}.png`, `spawnB-r4-{on,off}.png` - the r3 spawn views.
- `sandbag-r4-{on,off}.png` - the west emplacement shadow strip.
- `plateauTop-r4-{on,off}.png` - top-down phantom regression watch.

## Caveats

- Absolute luma values do not reproduce across machines/builds (the r3
  README's absolutes differ from these by a few points); RATIOS and
  on/off equality reproduce. Treat every absolute number here as
  this-machine evidence only.
- All renders are headless SwiftShader (CPU rasterizer), not a real GPU.
  Shadow-map performance on real hardware is unverified.
- No bot/player avatar in these renders; avatar shadow wiring is pinned by
  test, not shown here.

## Status: PARKED (2026-12-05)

Karim reviewed these pairs and preferred shadows-off in all 8; shadows-off is the locked
default look and shadow work is parked (see docs/adr/0004-fidelity-ledger.md, "Lighting r4
human review"). The r5 items above (acne on grazing grey faces, phantom floor band near T
spawn) are parked, not fixed.
