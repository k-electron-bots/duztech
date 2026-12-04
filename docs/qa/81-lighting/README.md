# #81 lighting QA shots (PR A: directional sun + shadow map + hemisphere ambient)

`shoot.mjs` runs two headless-Chrome practice sessions (vite on :5173) with
localStorage `duzShadowQuality` forced to `high` then `off`, same spawn view:

1. `1-high-east.png` - shadows on, facing the corridor: the sun-lit faces
   occluded from the west read dark (cast shadow)
2. `2-high-south.png` - shadows on, second angle
3. `3-off-east.png` - same view as 1, shadows off: those faces take full sun
4. `4-off-south.png` - same view as 2, shadows off

1 vs 3 is the decisive A/B: identical view, only the shadow flag differs.
Pixel diff (any channel > 12): ~72% of the frame.
