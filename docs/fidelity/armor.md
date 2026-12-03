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
flinch pitch = -min(0.1 x float(raw x mult), 4)   chest/stomach; float damage (stomach -3.875); legs 0; head left to #18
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

- Flinch damage on an ARMORED victim: the sim feeds the flinch the float damage BEFORE armor (`flinchDamage`, e.g. M4A1
  chest vs armor 100: 31 pre-armor vs 21 hp taken). Whether the reference flinch reads the pre-armor or the
  post-armor damage is NOT rig-checked (the #32 measurements are unarmored only). OPEN; rig check queued with the
  builder. Do not wire the armored flinch (ticket #18) until it is measured.
- Other weapons keep recalled ratios ([R], unverified). Replica-vs-rig only; independent verification pending.

Resolved (kept for the record): the exhaustion branch is rig-confirmed as health = int(raw - 2 x pool) (M4 pool 4 -> 23,
USP pool 5 -> 22, AWP pool 1 -> 112); the USP 15-vs-16 anomaly was a logging artifact (raw chest damage is an exact int).

## Evidence

`apps/server/test/armor-snap.test.ts` (snapshot floors stored float armor: 98.575 -> 98), `packages/sim/test/unarmored-truncation.test.ts` (#32), `packages/sim/test/armor-ratios.test.ts` and `gunplay.test.ts` (AK 36 dmg armored now 27 hp, truncated).
