
## 2026-12-02 — bullet RNG + spread model, tick-for-tick (glock)

Reference bullet randomness is now reproduced exactly: the seed-table
shared-random algorithm (from the reference's published engine sources),
`U_Srand(seed + 0xFE000000)`, two discarded draws, third draw mapped to
[-0.5, +0.5). Each bullet consumes four seed slots (seed+0..seed+3) as two
x/y pairs, summed. Implemented in `packages/sim/src/rng.ts` (`bulletSpread`).
`UserCmd` carries a 0-255 seed like the reference protocol; the client
randomizes per cmd, bots/server default to 0 — identical to a reference
fake client, which always draws in the same direction with magnitude
scaled by spread.

VERIFIED (differential harness, glock, standing, fake client):
- seed byte 0 -> bullet spread vector (-0.4815, -0.5583); all 8 measured
  wall impacts at 223.75u reproduced in-sim to measurement rounding
  (test: packages/sim/test/glock-harness.test.ts).
- base spread 0.01; first 2 shots free, then +0.00427 per consecutive
  shot, linear, no cap observed through 8 shots (replaces the old cubic
  accuracyFactor, which diverged from shot 2 and capped at 2.5x).
- no view punch on glock (punchangle 0.000 every frame).

Still UNVERIFIED (not invented; harness runs queued):
- accuracy decay rate between bursts; moving/airborne spread values;
  headshot multiplier; armor damage ratio; every other weapon's fire
  params; shotgun pellet seeding (assumed seed+4 per pellet).
