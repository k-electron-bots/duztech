# Fidelity spec: damage victim effects (flinch) + drowning

Requirements/constraints for our TypeScript sim, extracted from the reference
server sources and checked against the reference binary on the measurement
rig. Status tags per ADR 0004. Harness CSVs stay out of the repo.

## 1. Flinch (view punch when a player takes damage)

Requirements (sim: apply to the VICTIM on a bullet hit, replacing - not adding
to - the current punch vector; the existing global decay
(10 + len*0.5)/s per frame then recovers it):

- Head hit, no helmet (builder rig answer: x4 -> punch.x = dmg x -0.5 clamp -12, roll random clamp 9): pitch punch = -(post-multiplier damage) x 0.5,
  clamped at -12 (reached at 24+ post-mult damage); roll = (post-multiplier
  damage) x uniform(-1, 1), clamped +/-9. [R constants, mechanism VERIFIED]
- Head hit WITH helmet: no flinch (and no bleed) - armor suppresses it. [R]
- Chest or stomach hit, victim WITHOUT kevlar: pitch punch = -(post-multiplier damage) x 0.1,
  clamped at -4; no roll. VERIFIED (chest, below). With kevlar EQUIPPED (armor > 0 before the shot) the flinch is
  0, whatever the remaining value: the shot that zeroes the pool does not flinch, the next one does. Builder rig
  answer, 2026-12-03 (#32 review).
- Damage input: the PRE-ARMOR post-hitgroup FLOAT damage (RESOLVED, builder rig answer): armor changes only
  whether the flinch happens, not its size. `computeDamage().flinchDamage` carries it.
- Leg hit: no flinch, punch stays 0. VERIFIED (rig, issue #32). Arm hit: no flinch. [R]
- The flinch uses the FLOAT post-multiplier damage, not the int-truncated health taken: stomach 38.75 gives
  -3.875 (rig -3.874), while 38 hp is taken. VERIFIED (issue #32). Rule and wiring: `victimFlinch` (issue #18, below).
- Fall/drown and other non-bullet damage: no flinch path observed in the
  bullet switch; time-based damage does not punch. [R]

VERIFIED against the binary (flinch-chest-20261203.csv, glock chest 22.99 at
128u): punch.x = -2.299 exactly (damage x -0.1), punch.z = 0.000, and the
recovery follows the global decay per frame (-2.188, -2.077, ... gone in 21
frames at 100 fps; measured deltas 0.111/frame = (10 + 2.2 x 0.5) x 0.01).
A head-shot rig run is queued to pin the -12/+/-9 constants physically
(two attempts missed the head box at 128u; same code path as the verified
chest case).

Replica (issue #18): `victimFlinch` in `packages/sim/src/damage.ts` holds the rules and `Game.resolveShot`
applies them to the victim's current gun punch, so the global decay and the snapshot punch (client camera) carry
it with no client change. Details of the port:

- Components are ASSIGNED, not added, and only those the reference assigns: a chest/stomach hit sets pitch only
  (yaw and roll untouched), a head hit sets pitch and roll. Sim convention is punchPitch > 0 = kicked up, so
  punchPitch = -punch.x.
- Applied after the hit resolves, and only if the victim is still alive. Kevlar/helmet state is read before the
  shot's armor loss.
- The head roll draws from a separate seeded stream (`flinchRng`), so a flinch never shifts the spread/recoil
  draws; deterministic per game seed. Roll uses punchRoll (never offsets the fire direction).
- Bullet hits only (`resolveShot`). Knife hits go through `melee` and flinch is UNCHECKED for them; fall/drown
  do not flinch.
- Status: chest/stomach pitch and legs-none are rig-VERIFIED; head constants (x -0.5 clamp -12, z +/-9) are [R]
  from source, reported confirmed by the builder, and still need the head-box rig pin. Replica ported,
  independent verification pending.
- Tests: `packages/sim/test/victim-flinch.test.ts`, `packages/sim/test/unarmored-truncation.test.ts`.

## 2. Drowning

Requirement (only reachable if water volumes are ever ported - the arena's
water trench is currently a non-solid visual, an accepted DEVIATION):

- A fully submerged player (head under) has 12 s of air (AIRTIME). UNVERIFIED
  (source-read; judge flagged for binary confirmation when water is ported).
- After the air is spent: 1 damage tick per second; the tick amount starts
  at 3 and grows +1 per tick, capped at 5. Armor does not absorb drown
  (or fall) damage. UNVERIFIED (same).
- On surfacing, air refills and the total drowned health is returned
  slowly over time (drown-recover). UNVERIFIED (same).

Arena water survey (BSP data, 2026-12-03): the trench water surface is flat
at z=-64 spanning x -1920..-1664, y -1008..48; trench floor z=-320, so max
depth 256u (3.5x the 72u standing height - full submersion possible). The
plateau ring (z=224) bridges over it, but the ground-level corridor (z=-64)
is interrupted by the water: crossing at ground level drops the player in.
Submerged cover exists (statue crown at z=-32, blocks at -144/-256); grass
banks at the trench ends (y 64..192 and y -1088..-1024) rise -320 -> -64.
Judge ruling (via main, 2026-12-03): full submersion is possible on a normal
route, so water gets option (b): minimal swim + drowning, when scheduled.

## Punch is player-level (issue #18 review)

In 1.6 `punchangle` belongs to the player, not the weapon. The sim stores it on the active gun for historical
reasons, so a weapon switch now moves the whole vector (pitch, yaw, roll) to the newly active gun and zeroes the
old one. It keeps decaying on whichever gun is active and never returns undecayed on switch-back. Applies to recoil
and flinch alike. [R] replica-ported, independent verification pending.
