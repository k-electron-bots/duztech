# Scope overlay QA shots

`shoot.mjs` drives a headless-Chrome session in a real hosted room (vite dev server
on :5173), grants the AWP server-side, and captures the scope overlay states:

1. `1-unscoped.png` - no overlay, normal crosshair + viewmodel
2. `2-scoped-fov40.png` - first zoom (FOV 40): black surround, full-height
   circle, fine cross lines, viewmodel hidden
3. `3-scoped-fov10.png` - second zoom (FOV 10): same overlay, deeper zoom
4. `4-unscoped-again.png` - overlay fully removed after unscoping
5. `5-scoped-fov40-43.png` / `5-scoped-fov40-219.png` - aspect sweep at 4:3
   (1024x768) and 21:9 (2560x1080): the circle stays screen-height with a full
   black surround and fine cross lines on both

Run: `cd apps/server && npx tsx ../../docs/qa/scope-overlay/shoot.mjs` from a
directory where `playwright-core` resolves, with `npx vite --port 5173` serving
`apps/client` (its stock proxy forwards /ws to :8080; `PORT` env overrides). The
script starts the game server in-process, creates the room through the real UI
(Create room -> Join Blue), and drives the Room server-side (harness shortcut).
