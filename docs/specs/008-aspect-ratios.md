# 008 - Reference aspect ratios, bars and FOV (rows 1.57, 1.183)

Status: spec. Karim (Dec 4): "Your reference aspect ratios are 4:3, 16:10 and 16:9. Anything wider or
taller gets black bars." and "Fov should be exactly from 1.6 at these resolutions." Desktop only.

Labels: **[R]** read in public source. **[U]** our own choice, no oracle. Nothing here is VERIFIED:
the reference renderer is closed and the rig cannot produce client pixels.

## Karim's wording and our reading (Karim to correct)

Only three ratios are ever rendered: 4:3, 16:10, 16:9. The 3D view is the largest centered rectangle of
one of those ratios that fits the window; the rest of the window is pure black bars.

1. Window wider than 16:9 (e.g. 2560x1080): 16:9 view, pillarbox bars left and right.
2. Window taller than 4:3 (e.g. 900x900): 4:3 view, letterbox bars top and bottom.
3. Window between 4:3 and 16:9: pick the nearest of the three ratios (by log ratio distance, so the
   midpoint is geometric) and bar the remainder, so the view is always exactly one of the three.
   [U] reading: "between" windows are NOT stretched to the full window. If Karim wants them to fill the
   window at the nearest ratio instead, only `layoutViewport` changes.
4. An exact 4:3, 16:10 or 16:9 window has no bars.

## FOV, ported from the reference engine projection

`default_fov` 90 is a HORIZONTAL FOV at 4:3 (public default; row 1.57 previously used 90 as the VERTICAL
FOV, which was wrong: it rendered 106.26 deg horizontal at 4:3).

[R] Xash3D FWGS `engine/client/cl_view.c` (open reimplementation of the GoldSrc engine, the client in
`cs16-client` runs on it), `V_GetRefParams`, `V_CalcFov`, `V_AdjustFov`:
- `fov_y = V_CalcFov(fov_x, width, height)`: `2 * atan(height / (width / tan(fov_x / 2)))`, so the engine
  fov is horizontal and vertical follows the viewport.
- Widescreen (`r_adjust_fov` 1, the default): `V_AdjustFov` takes the vertical FOV the same `fov_x` has at
  640x480 (4:3) and keeps it, then derives horizontal: `fov_x' = 2 * atan(tan(fov_y4:3 / 2) * w / h)`.
  Vertical extent stays the 4:3 one, horizontal widens (horizontal-plus). 4:3 and 5:4 return untouched.
- Weaker corroboration: ValveSoftware/halflife#1978 is a 2013 user feature request listing the expected
  values 90 on 16:9 = 106.26, 16:10 = 100.39, 4:3 = 90; Valve's 2024 close comment says the Dec 2023
  update added an "Allow widescreen Field of View" option. These are not a Valve statement of the formula
  or of a default, but the numbers match the Xash port exactly.
- [U] The closed stock `hw.dll` was not disassembled. The Xash port is read, the stock numbers are only the
  user-listed expectations above.

Per rendered ratio at default_fov 90 (vertical = 73.7398 deg in all three):

| ratio | horizontal | vertical |
|-------|-----------:|---------:|
| 4:3   | 90.0000    | 73.7398  |
| 16:10 | 100.3893   | 73.7398  |
| 16:9  | 106.2602   | 73.7398  |

Zoom FOVs (AWP 40 and 10) are horizontal at 4:3 and go through the same function: vertical =
`2 * atan(tan(fov / 2) * 3 / 4)`, horizontal widens with the ratio. Mouse zoom sensitivity keeps using the
horizontal 4:3 numbers (`fov / 90`), unchanged. The three.js camera takes the vertical value and the
viewport aspect.

## HUD and input

- Canvas, HUD, crosshair, scope, team-select panel and sensitivity panel are all laid out inside the
  3D rectangle (CSS custom properties `--vx --vy --vw --vh`). The bars are pure black (`#000`), no UI in
  them. The Build/credit line stays at the window bottom and stays readable (it sits in the bottom bar
  when there is one).
- The crosshair is at the center of the 3D rectangle. Its pixel gap is computed from the rectangle
  height. Mouse look uses pointer lock movement deltas, so there are no pointer coordinates to remap.
- Resize recomputes the rectangle, canvas, camera aspect and viewmodel aspect.
- The lobby (pre-game menu) is not part of the 3D view and keeps the full window.

## Test seams

`apps/client/src/viewport.ts` is pure: `layoutViewport(w, h)`, `horizontalFov`, `verticalFov`. Tests in
`apps/client/test/viewport.test.ts` pin the five verification windows, the ratio choice, bars, and the
per-ratio FOV numbers. `hud-layout.test.ts` keeps pinning the HUD stack. Screenshots at 1280x720,
1440x900, 1024x768, 2560x1080 and 900x900 are the pixel check (in the PR).

## Adaptive 3D canvas backing

The 3D scene target and the canvas drawing buffer both follow the selected render scale. At
100% the original native backing and antialiasing are unchanged. Lower tiers change only the
3D pixel buffers, never the CSS rectangle, HUD, crosshair, FOV, input or MSAA ladder. The browser
scales the resolved 3D canvas to the same CSS rectangle. This can change texture or edge filtering
at reduced tiers.

Apply quality-driven backing changes before drawing the first frame at the new tier so changing
the canvas size cannot clear a frame just drawn. A viewport resize uses the current tier and keeps
the existing centered bands. Restore the original backing when quality returns to 100%.

Browser seam: verify drawing buffer size, CSS and HUD bounds and pixels in the existing two-seat
client for pinned tiers, quality transitions, and aspect-ratio resize. Compare the same camera for
pixel equality at full quality and inspect weapon, remote avatar and HUD at the lower tiers. Frame
capture should keep recording through quality changes, but still end on a real viewport/DPR change.
