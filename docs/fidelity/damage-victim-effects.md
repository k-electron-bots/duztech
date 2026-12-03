# Fidelity spec: damage victim effects (flinch) + drowning

Requirements/constraints for our TypeScript sim, extracted from the reference
server sources and checked against the reference binary on the measurement
rig. Status tags per ADR 0004. Harness CSVs stay out of the repo.

## 1. Flinch (view punch when a player takes damage)

Requirements (sim: apply to the VICTIM on a bullet hit, replacing - not adding
to - the current punch vector; the existing global decay
(10 + len*0.5)/s per frame then recovers it):

- Head hit, no helmet: pitch punch = -(post-multiplier damage) x 0.5,
  clamped at -12 (reached at 24+ post-mult damage); roll = (post-multiplier
  damage) x uniform(-1, 1), clamped +/-9. [R constants, mechanism VERIFIED]
- Head hit WITH helmet: no flinch (and no bleed) - armor suppresses it. [R]
- Chest or stomach hit: pitch punch = -(post-multiplier damage) x 0.1,
  clamped at -4; no roll. VERIFIED (chest, below).
- Arm or leg hit: no flinch. [R]
- Fall/drown and other non-bullet damage: no flinch path observed in the
  bullet switch; time-based damage does not punch. [R]

VERIFIED against the binary (flinch-chest-20261203.csv, glock chest 22.99 at
128u): punch.x = -2.299 exactly (damage x -0.1), punch.z = 0.000, and the
recovery follows the global decay per frame (-2.188, -2.077, ... gone in 21
frames at 100 fps; measured deltas 0.111/frame = (10 + 2.2 x 0.5) x 0.01).
A head-shot rig run is queued to pin the -12/+/-9 constants physically
(two attempts missed the head box at 128u; same code path as the verified
chest case).

Sim gap (ticket): the sim currently does nothing to a victim's view on
being shot. Punch on the victim must feed the same PM_DropPunchAngle-style
decay the weapon kick uses.

## 2. Drowning

Requirement (only reachable if water volumes are ever ported - the arena's
water trench is currently a non-solid visual, an accepted DEVIATION):

- A fully submerged player (head under) has 12 s of air (AIRTIME). [R]
- After the air is spent: 1 damage tick per second; the tick amount starts
  at 3 and grows +1 per tick, capped at 5. Armor does not absorb drown
  (or fall) damage. [R]
- On surfacing, air refills and the total drowned health is returned
  slowly over time (drown-recover). [R]

Status: [R] source-pinned, no rig run (no water volume exists on the rig
map). Deliberately not ported: swim physics and drowning, until water is in
product scope (decision routed to the judge via main).
