# 005 - Nav coverage analysis

How we check that the generated navigation graph covers the arena, and what it
deliberately does not cover.

## Method

`packages/sim/test/nav-coverage.test.ts` samples the map collision hull on a
32u lattice and keeps every standable point (a player hull at rest on solid
ground, not in a wall). For each standable point it asks two questions:

1. Is it covered by the nav graph (within 48u XY and 24u z of a node)?
2. Could a player plausibly get there? A generous flood fill from spawn that
   walks 8-connected lattice steps, drops any distance, jumps up to 80u, and
   ignores walls. If even this flood cannot reach a point, no player can stand
   there in play.

A missed point is acceptable only when a player can never stand there dry:

- **Underwater.** The channel floor. Bots path on dry land by design: a
  swimming player is never `onGround`, so no node or edge can end in water.
- **Sealed out of play.** Rooftops and void pockets the generous flood cannot
  reach (about 280 points at z 320-447, plus the channel's wet south lip).

## The one known gap

A crouch-jump ledge over the pit beside the CT spawn (x -2304..-2144,
y -560..-432, z 32) is reachable by a real simulated jump but has no node.
The slice-1 review found it. The coverage test asserts that every missed dry
reachable point falls inside exactly this box, so no new gap can sneak in.

Closing it needs **generator landing discovery**: claiming verified jump
landings as new nodes (not only linking existing ones), with drop links back
down. That changes generator output shape and exposed fragile interactions
around the water channel in a first attempt, so it is deferred to its own
follow-up change rather than folded into the nav-graph PR.

## Follower hardening found through this work

Two follower fixes came out of replaying bots on the graph:

- A jump edge must launch from the node's own floor height (`LAUNCH_Z = 6`,
  not the 26u arrival tolerance): a bot sliding down the slope above a launch
  node started the recorded jump 23u high and fell into the channel.
- A jump landing far from the edge's target node means the jump failed:
  the follower reports `lost` and replans instead of advancing to an edge it
  cannot walk from that spot (`LAND_XY = 56`, `LAND_Z = 32`; the generator's
  jump robustness check keeps accepted touchdowns within 44u XY / 20u z).
