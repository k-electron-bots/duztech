# Landing view punch (spec, issue #23)

Tags: VERIFIED = measured on the stock reference server (rig). [R] = published reverse-engineered
sources. Desktop only.

## Behavior

- Fires on the landing step (same event as fall damage, issue #21) when fall velocity is above
  250 u/s. Threshold [R]: published sources, consistent with the drop captures.
- Pitch punch = fallVelocity x 0.013 degrees, view kicked down. VERIFIED: rig fall464 (464u drop)
  measured punch.z = impact velocity x 0.013 exactly (10.712 at 824 u/s).
- The punch is assigned to the pitch component (not added to recoil already present); yaw untouched.
- Recovery: the existing punch decay (len -= (10 + len x 0.5) x dt), the same rule already verified
  for recoil (PM_DropPunchAngle). The rig saw a spring-style decay; the replica reuses this rule and
  does not claim a per-frame match of the landing decay tail.
- Applied after the tick's decay step, so the landing tick reads the full value.
- It is the gun's punch state like all punch in the sim, so it reaches the camera through the
  existing snapshot field and also offsets the fire direction (as recoil does).
- Sign convention: sim punch pitch positive = kicked up, so a landing is negative.
- Punch (250+) and damage (500+) are separate effects of the same landing event.

## Evidence

Test `packages/sim/test/landing-punch.test.ts`: 464u drop gives -impact x 0.013 on the landing tick
(impact ~ 824 u/s), decays tick by tick by the decay rule, returns to 0; 824 u/s worked example
-10.712; drops at ~219 u/s give no punch, ~268 u/s give one; a 392 u/s landing punches (~ -5.1) with
no health loss.

Not covered: landing sound and speed penalty (row 1.77, client side / none observed).
