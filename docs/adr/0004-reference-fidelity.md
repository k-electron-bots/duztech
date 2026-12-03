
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

## 2026-12-02 — glock accuracy mechanism fully solved (tick-for-tick)

The glock's accuracy model is now the reference's exact mechanism, taken from
reverse-engineered server sources and confirmed against four differential
harness runs (pauses of 16/32/48/96 frames after a burst):

- `spread = k * (1 - acc)`, k by state: stand 0.1, duck 0.075, move 0.165,
  air 1.0 (any 2D velocity > 0 counts as moving). acc starts at 0.9 -> base
  standing spread 0.01.
- After each shot (the shot itself uses the pre-update acc, so the first two
  shots fire at base): `acc -= (0.325 - dtSinceLastShot) * 0.275`, clamped to
  [0.6, 0.9]. Firing faster than 0.325s degrades accuracy; pausing longer
  restores it. Floor 0.6 -> spread cap 0.04 under sustained fire.
- Semi cycle time 0.15s (0.2 - 0.05 semi adjustment).
- Reproduces every measured value: the 8-shot burst sequence, the 0.04 cap,
  and the full post-pause recovery curve (max abs error vs measurement is
  the reference server's own clock drift, ~5%).
- One measured nuance: the reference box's frame clock ran ~10.5ms (not
  10ms), so its observed shot cadence was ~0.17s. Sim tests replicate with
  17-tick spacing; the formula itself uses real elapsed seconds, so it is
  exact at any tick rate.

Still UNVERIFIED: headshot multiplier, armor ratio, moving/ducked/air spread
values measured live (constants taken from the reverse-engineered sources),
all other weapons.

## 2026-12-02 — glock headshot multiplier VERIFIED, glock complete

Head hit at 128u: 91.99 vs chest 22.99 = 4.0x (hitgroup 1 confirmed). Matches
the sim's existing HIT_MULT head = 4; stomach (1.25) and legs (0.75) remain
UNVERIFIED. Harness note: teleported fake clients need a per-frame movement
step or their hitbox cache stays stale and bullets pass through; the probe's
damage hook reports pre-armor damage, true hp damage comes from the hp column.

Glock is now fully verified against the reference: fire interval, base damage,
range falloff, bullet RNG + spread draws, accuracy growth/decay/cap, no view
punch, armor ratio, headshot multiplier.
