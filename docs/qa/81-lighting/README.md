# #81 lighting QA shots (fixed build, 45-degree sun)

Build 97edee6 (+QA shots commit), 1280x720. Sun travels +x at 45 degrees, so
cast shadows fall EAST (+x) of their objects - several earlier "no shadows"
reads (mine and the reviewer's oblique) looked on the west side.

In-game (practice mode, walked, real play):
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
