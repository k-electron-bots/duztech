# Scope overlay QA shots

`shoot.mjs` drives a headless-Chrome practice session (vite dev server on
:5173), grants the AWP, and captures the scope overlay states:

1. `1-unscoped.png` - no overlay, normal crosshair + viewmodel
2. `2-scoped-fov40.png` - first zoom (FOV 40): black surround, full-height
   circle, fine cross lines, viewmodel hidden
3. `3-scoped-fov10.png` - second zoom (FOV 10): same overlay, deeper zoom
4. `4-unscoped-again.png` - overlay fully removed after unscoping

Run: `node shoot.mjs` from a directory where `playwright-core` resolves,
with `npx vite --port 5173` serving `apps/client`.
