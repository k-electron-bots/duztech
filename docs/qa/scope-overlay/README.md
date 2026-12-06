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
`apps/client`. The script starts the game server in-process on :8080, matching the
stock vite proxy (apps/client/vite.config.ts hardcodes the /ws target to :8080);
the `PORT` env moves the in-process server only when the proxy is pointed at the
same port. The room is created through the real UI (Create room -> Join Blue) with
`?bots=1` (a solo room never leaves the freeze; a full bot fight can end the round
mid-run) plus god mode, and the AWP grant goes through the server-side Room
(harness shortcut).
