# Lighting spec - reference arena (rig data vs our styling)

Karim ruling (2026-12-03, via main): no bundled original textures/lightmaps; keep
flat or our own look, BUT figure out the map's light source and shadows must work.

Column A below is measured from the reference BSP (entity lump + lightmap lump,
2026-12-03). Column B is our styling choice. Keep them separate.

## A. Measured from the reference BSP

### Light entities (full census)
- Exactly ONE light entity in the whole map: a `light_environment` (the sun).
  No point lights, no spot lights, no other light sources.
- origin `-1760 -273 1520` (far above the arena center; position is nominal for
  an environment light, direction is what matters).
- angles `0 0 0`: light travels toward +x (east), pitch 0 (horizontal).
- `_light 255 255 128 200`: warm pale yellow, brightness 200.
- worldspawn has no ambient key; no `_ambient`, no `_diffuse_light` keys anywhere.

### Lightmap-derived measurements
Luxel-weighted average brightness (0-255) by face orientation:

| Face orientation | Avg brightness | Interpretation |
| --- | --- | --- |
| -x (west-facing walls) | 128.2 (peak 230) | direct sun |
| -z (down-facing, undersides) | 95.2 | bounce-lit |
| -y (south-facing) | 75.7 | ambient/bounce only |
| +y (north-facing) | 74.6 | ambient/bounce only |
| +z (floors, up-facing) | 72.3 | NO direct sun - ambient/bounce only |
| +x (east-facing walls) | 68.8 | ambient/bounce only |

- Sun azimuth: west-facing walls are ~1.7-1.8x brighter than floors and ~1.9x
  brighter than east-facing walls; every one of the brightest faces in the map
  has normal (-1,0,0). The sun sits to the WEST and shines toward +x, exactly
  matching the entity's yaw 0. Confirmed independently of the entity data.
- Sun color on directly lit surfaces: average luxel RGB (255, 255, 181) on the
  brightest west walls (saturated from the entity's 255 255 128).
- Ambient/shadow floor: darkest shadowed floors read flat neutral (7, 7, 7) -
  about 3% gray, NO color tint in shadow.
- Floors average 76 (min 7, max 101, stdev 20.5): floors receive no direct sun,
  and hard-edged shadows from walls/statues/ledges cross them (7 in full shadow
  vs 101 near lit walls). Shadow edges are sharp at the reference lightmap
  density (1 luxel per 16 units).
- Sun elevation: the entity says pitch 0 (horizontal, sunset-style grazing
  light). Floors getting zero direct sun supports a very low sun; the
  wall/floor brightness ratio (~1.7) is consistent with elevation roughly
  0-30 degrees. Treat the exact elevation as unmeasured; the measured facts are
  azimuth west (+x travel) and "floors are not directly lit".

## B. Our styling (to implement - recommendation)
- One directional sun (#85 r3 ruling): direction of travel (+1, 0, -2.14)
  normalized - from the west at ~65 degrees elevation, steeper than the first
  implementation (~15 degrees), so floors get direct sun and shadowed areas
  stay local to their casters. Color warm pale yellow around
  RGB (1.0, 1.0, 0.71) matching the measured lit-wall tint, intensity tuned so
  directly lit surfaces read ~2x ambient-lit ones (measured ratio 128 vs ~72).
- Ambient: neutral gray (NO tint), raised in r3 to ~0.32 so shadowed floors
  stay readable (measured post-fix: shadowed grass 67.8 vs lit 158.1 luma),
  with a mild sky/ground hemisphere term so undersides read brighter than
  shadowed floors (measured 95 vs 7 - the reference has strong bounce on
  down-facing surfaces). The hemisphere's up axis is +z (the scene is z-up).
- Shadows: real-time shadow map (or equivalent) from the sun direction; must
  reproduce hard-edged building/statue/ledge shadows on floors. Reference
  shadow edges are hard (lightmap at 16u/luxel); a single 2048-4096 shadow map
  over the arena bounds x[-3088,-488] y[-1344,1152] z[-389,449] should match
  that density. Shadow-map bias -0.002: the render data carries polys exactly
  coplanar under walkable floors (buried -2AzDirt sheets at z=224 under the
  plateau deck); without the larger constant bias they tie in the depth pass
  and phantom-shadow whole floors (r3 bisect + bias sweep, qa/81-lighting-r3).
- NO point lights or spot lights: the reference has none. Do not add any.

## Verification notes
- Entity census and lightmap analysis scripts ran directly on the reference BSP
  file; numbers above are from the actual shipped data, not source reads.
- The elevation number (0-30 degrees) is the only soft value; everything else is
  a direct measurement or an entity keyvalue.

## C. Geometry note: stairs / ledges / steps (for procedural readability pass)

Up-facing surface levels extracted from the reference BSP render faces
(2026-12-03). Karim wants our own procedural textures/gradients to make these
readable under the lighting model.

**Staircases** (16u risers, ~16u treads, full arena width x[-2560,-1024]):
- North flight: z=48 at y[-128,-112] rising to z=208 at y[32,48] (11 steps,
  +y upward) - main route from the mid floor to the west ledge top (z=208).
- South flight: z=-48 at y[-960,...] rising through z=-32,-16,0,16 to z=32 at
  y[-144,-128] (6 steps, +y upward) - connects the low south floor (z=-64)
  toward the mid level.

**Ledges / decks**:
- West armoury ledge: top z=208 (block x[-2560,-2464] y[-224,48], sides
  z[-64,208]).
- East armoury ledge: top z=224 around x[-1056,-912] (AWP/M4 rows), with a roof
  slab bottom at z=320 above it and a torso-height header beam y~537..549
  z~255..320; north wall at y~632.
- Main upper plateau: z=224, 104 faces spanning x[-2688,-880] y[-1024,944].
- Sandbag emplacements: walls z=224..304 at y[416,432] (16u thick), with a
  z=264 mid-step on top faces (x[-2432,-1125] y[430,632] and x[-1144,-941]
  y[424,648]).
- Statue blocks: solid 96x96x96 concrete, e.g. AzStatA
  [-2272,-544,-64]..[-2176,-448,32] (top z=32).
- Upper trim ring: z=400 faces (x[-2688,-880] y[48,968]) and ledge-roof z=320.

**Water trench**: surface z=-64 over x[-1920,-1664] y[-1024,64]; floor z=-256
(192u deep); banks at both ends are the swim-out routes; the trench interrupts
the ground corridor with plateau-ring bridges above.

Riser heights are exactly 16u everywhere - a gradient band per riser or a
step-edge stripe at each 16u break will read cleanly from the sun direction
(west, +x travel): north- and south-facing step faces get no direct sun, so the
readability cue must come from the texture gradient, not the lighting.
