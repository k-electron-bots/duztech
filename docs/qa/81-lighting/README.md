# #81 lighting QA shots (r2, 45-degree sun) - SUPERSEDED by 81-lighting-r3

Build 97edee6 (+QA shots commit), 1280x720. Honest caveats, added in r3:
- The r2 sun (45 degrees) was replaced by the r3 ruling (~65 degrees).
- `bot-shadow-ingame.png` reads uniformly dark: the floor there was
  phantom-shadowed by coplanar buried polys winning the shadow-depth tie
  (root-caused and fixed in r3 via SHADOW_BIAS -0.002). The bot's own shadow
  is not separable from that artifact; do not cite this shot as evidence of a
  working avatar shadow.
- The r2 cameras framed out the worst of the phantom shadowing, which is why
  the accepted r2 pack never surfaced it. Kept below for the record. Sun travels +x at 45 degrees, so
cast shadows fall EAST (+x) of their objects - several earlier "no shadows"
reads (mine and the reviewer's oblique) looked on the west side.

In-game (walked, real play; captured while the offline practice mode existed - the harness
now runs the same flow in a hosted room via Create room):

Harness note (current shoot.mjs): the script starts the game server in-process and opens the
room with `?bots=1` - exactly one bot, because a solo room never leaves the freeze (the sim
does not tick with one player) while a full bot fight can end the round mid-run - plus a
god-mode interval so the one bot cannot kill the shooter. PORT env moves the in-process
server off :8080; the vite dev proxy target is hardcoded to :8080 in
apps/client/vite.config.ts, so a non-default PORT needs a matching proxy override.
- `bot-shadow-ingame.png` - blue bot on the courtyard grass, its cast shadow
  visible as the dark patch at its feet extending east (right). HP 100, alive.
- `block-shadow-spectate.png` - death-spectate view: the elevated block casts a
  clear dark shadow onto the grass below it.

Same-build scene renders (buildMap + addLights, the game's own code path,
composed cameras - same method as the reviewer's top-down/oblique renders):
- `courtyard-top-on.png` / `courtyard-top-off.png` - top-down pair over the
  spawn courtyard. With shadows on, the tall slabs and the box cast dark bands
  to their east; with shadows off those bands vanish and the whole map lifts.
- `pillar-mechanism-check.png` - mechanism isolation: map casters disabled,
  one test pillar at the courtyard edge; it casts a crisp shadow east across
  the floor. Proves the shadow pipeline works end to end in the map scene.
- `shadows-on.png` / `shadows-off.png` - spawn-view on/off pair: 22.6%
  strong-diff pixels, but mostly the global wall/roof shadow lift, kept for
  the record; the shots above are the decisive evidence.
- `yaw0.png` / `yaw90.png` / `yaw180.png` - spawn yaw sweep.

Open: a walked player-height shot framing statue shadow + sandbag shadow in
one view is still to come; the statue sits in the water pit so its above-grass
silhouette is small, and the sandbag emplacement is on the raised east
platform (both visible in the courtyard-top pair).
