# Fall damage and landing (spec, issue #21)

Tags: VERIFIED = measured on the stock reference server (rig, tier A). [R] = published
reverse-engineered sources (tier B). Desktop only.

## Behavior

On the step that turns an airborne player grounded, the sim reads the fall velocity (downward
u/s tracked at the end of the previous airborne step) and applies

```
dmg = (fallVelocity - 500) x (100/600) x 1.25        VERIFIED, 5-point profile
```

- fallVelocity <= 500: no damage, no event.
- Not reduced by armor ([R]: the reference marks fall damage as bypassing armor).
- Self-inflicted: `fall` event, no attacker. A lethal fall emits a `kill` with killer = victim,
  weapon `fall`; deaths +1, kills unchanged. Round elimination then follows the normal path.
- Fall velocity is integrated per 10 ms tick (gravity 800 u/s^2, half-gravity at each end of the
  step), which reproduces the 0.5-1% shortfall vs closed-form free fall that the rig measured.
- Fatal speed constant 1100 u/s is exported (`FALL_FATAL_VELOCITY`); the formula already exceeds
  100 hp from 980 u/s, so it adds no separate rule.
- Damage is kept unrounded, as the reference does.

## Evidence

| drop (u) | rig dmg | replica dmg (test) |
|---|---|---|
| 100 | 0 | 0 (fv 392) |
| 159 | 0 | 0 (fv 496) |
| 200 | 12.49 | 12.50 (fv 560) |
| 319 | 44.16 | 44.17 (fv 712) |
| 449 | 70.83 | 70.83 (fv 840) |
| 700 | 115.83 | 115.83 (fv 1056) |

Test: `packages/sim/test/fall-damage.test.ts` (differential, tolerance 0.05 hp). Replica numbers are
the sim's own output compared to rig measurements, not a second independent measurement.

## Not covered here

Landing view punch (fv >= 296 gate): issues #23, #33. Landing sound, speed penalty: client rows (1.77).
