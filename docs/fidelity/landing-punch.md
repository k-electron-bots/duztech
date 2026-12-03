# Landing view punch (spec, issue #23)

Tags: VERIFIED = measured on the stock reference server (rig). [R] = published reverse-engineered
sources. Desktop only.

## Correction (judge ruling)

An earlier version of this doc and port used the pitch component. Source plus rig say ROLL: the
original game DLL assigns `punchangle[2]` (roll) = fallVelocity x 0.013, and the rig capture read
`punch.z` (index 2). Doc said pitch; source and rig say roll. The port now rolls the camera and does
not touch pitch punch.

## Behavior

- Fires on the landing step (same event as fall damage, issue #21) when fall velocity is above
  250 u/s (threshold kept as measured/consistent with the captures; exactly 250 does not fire).
- Roll punch = fallVelocity x 0.013 degrees. VERIFIED magnitude: rig fall464 (464u drop) measured
  punch.z = impact velocity x 0.013 exactly (10.712 at 824 u/s).
- Assigned, not added. Pitch and yaw punch (recoil) are untouched. Roll never enters the fire
  direction (unlike pitch recoil), so landing does not change where shots go.
- Recovery: shared punch decay, len -= (10 + len x 0.5) x dt over the full punch vector
  (pitch, yaw, roll), the rule already verified for recoil. The rig saw a spring-style decay; no
  per-frame match of the landing tail is claimed.
- Applied after the tick's decay step, so the landing tick reads the full value. Not re-applied on
  hold ticks.
- It follows the player across weapon switches (carried to the newly held gun).
- Client draws it as camera roll about the view axis. Lean direction (sign) is not observable in the
  rig data: positive roll is drawn clockwise-lean [R]. Magnitude is the verified part.
- Punch (250+) and damage (500+) are separate effects of the same landing event.

## Evidence

`packages/sim/test/landing-punch.test.ts`: 464u drop gives impact x 0.013 on the landing tick
(824 u/s worked example: 10.712), tick-by-tick decay to 0; 250 u/s boundary; ~219 u/s no punch,
~268 u/s punch; recoil pitch/yaw untouched and second landing replaces; roll shares the vector
decay; fire direction identical with roll set; hold tick; weapon switch; 392 u/s rolls without
damage. `apps/client/test/punch.test.ts`: roll decay and no effect on aim angles.

Not covered: landing sound and speed penalty (row 1.77, client side / none observed).
