# #81 lighting QA shots (fixed build)

Build 3eea4a6, `?shadowQuality=low`, 1280x720, practice mode from spawn.

- `yaw0.png` / `yaw90.png` / `yaw180.png` — spawn yaw sweep. Directional shading:
  west-facing faces (toward the sun) render brighter than east-facing and
  north/south faces; the staircase side shows the step banding clearly.
- `shadows-on.png` / `shadows-off.png` — same view with shadowQuality=low vs off.
  The whole-frame diff is confined to the floor band (y>423): the staircase and
  western geometry cast a visible floor shadow with shadows on, absent with
  shadows off. Mean per-channel abs diff 1.0/255; the cast shadow shows as a
  luminance drop in that band.

Correction to the earlier claim in this PR: the first on/off pair claimed a 72%
strong-diff pixel share; the reviewer's measurement on those shots was 47%, and
both shots predated the sun-target/frustum fix so sun-facing faces went
uniformly dark. The pair above is from the fixed build.

Open measurement: the rendered lit:unlit wall luminance ratio still needs a
clean same-material crop pair; quick crops from the yaw sweep gave inconsistent
pairs (occluders and fog), so SUN_INTENSITY is set back inside the original
1.7-2.1 band (1.9) rather than the analytic 0.5 estimate, which rendered only
~1.2x. The analytic Lambert pin was replaced by the band pin in
lighting.test.ts.
