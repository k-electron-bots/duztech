# Kevlar damage model (spec, issue #26, corrected by issue #30)

Tags: VERIFIED = measured on the stock reference server (rig, float-logged). Desktop only.
This supersedes the #26 model (0.6775 / 0.974 fit, armor floored), which read integer health as float.

## Model

Per shot, victim has armor and the hitgroup is armored (head only with helmet):

```
health_damage  = trunc(ratio x raw)                 int, truncated (reference passes int(flDamage) to the health path)
armor_consumed = (raw - ratio x raw) x 0.5          float, never truncated, from the untruncated health share
if armor_consumed > armor pool: armor_consumed = pool; health = trunc(raw - 2 x pool)   (reference exhaustion form)
```

Unarmored (and head without helmet) damage follows the same truncation (issue #32, rig-measured, M4A1 raw chest 31.0):

```
health_taken = trunc(raw x hitgroup_mult)    stomach 38.75 -> 38, legs 23.25 -> 23, chest 31 -> 31, head 124 -> 124
flinch pitch = -min(0.1 x float(raw x mult), 4)   chest/stomach only; float damage (stomach -3.875), legs none
```

`computeDamage` returns `flinchDamage` (the untruncated product) for the flinch path; `flinchPitch` in
`packages/sim/src/damage.ts` holds the rule. Not wired into the Game loop: victim flinch is ticket #18.

Stored armor is a float. Snapshot and HUD floor it for display only.

| weapon | ratio | rig raw | rig health | rig armor consumed (float) | sim (raw floored) |
|---|---|---|---|---|---|
| USP | 0.500 | 31.99 | 16 | 8.001 | 32 -> 16 / 8.0 |
| M4A1 | 0.700 | 30.99 | 21 (int of 21.693) | 4.6485 | 31 -> 21 / 4.65 |
| AWP | 0.975 | 113.99 | 111 (int of 111.14) | 1.4249 | 114 -> 111 / 1.425 |

Head + helmet M4A1 (rig raw 123.99): health 86 (int of 86.793), armor 18.6. Sim raw 124 -> 86 / 18.6. No separate helmet term on the armor side.

## Open

- USP 15-vs-16 boundary: 0.5 x 31.99 = 15.995 would truncate to 15, rig shows 16 (3/3). The sim floors raw to 32 so it yields 16 and matches, but the cause is unresolved (raw a hair above 31.99, or a rounding subtlety). 1 hp boundary discrepancy, not silently dropped.
- Exhaustion branch: the issue text says health takes `raw - armor_pool`; the reference form kept here is `raw - 2 x pool` (armor absorbs at 2:1). Not measured on the rig. UNVERIFIED, flagged for the fidelity judge.
- Other weapons keep recalled ratios ([R], unverified). Replica-vs-rig only; independent verification pending.

## Evidence

`apps/server/test/armor-snap.test.ts` (snapshot floors stored float armor: 98.575 -> 98), `packages/sim/test/unarmored-truncation.test.ts` (#32), `packages/sim/test/armor-ratios.test.ts` and `gunplay.test.ts` (AK 36 dmg armored now 27 hp, truncated).
