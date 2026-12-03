# Glock-18 burst-fire mode and semi cycle (spec, issue #22)

Tags: VERIFIED = measured on the stock reference server binary (rig). [R] = published
reverse-engineered sources. INTERPRETATION = chosen by the port, not measured. Desktop only.
Binary beats sources throughout (same doctrine as the 3.0 s round dwell).

## Behavior

- Toggle: secondary attack (attack2) toggles burst mode; secondary refire gate 0.3 s (30 ticks).
  VERIFIED. Not allowed in the middle of a burst (INTERPRETATION).
- Burst: with burst mode on, one primary press fires exactly 3 rounds, 10 ms apart (1 tick).
  VERIFIED on the binary. The sources schedule follow-ups 0.1 s later through an idle-time
  mechanism: the binary does not, so the 10 ms spacing is ported.
- Each burst round is a full shot: it uses a round of ammo and runs the normal spread, accuracy
  and recoil update. The burst ends early when the magazine empties, a reload starts, or the
  weapon is switched away.
- Refire after a burst: VERIFIED that taps 0.5 s apart all fired full bursts (5/5), so nothing
  blocks a 0.5 s tap. The actual gate length is NOT measured. INTERPRETATION: the primary gate after
  a burst is 0.5 s from the press (`gateTicks: 50`). A tighter tap (for example 0.3 s) is blocked
  here; if the reference does not block it, this is a deviation. Open row for a tap-spacing sweep.
- Semi mode: 0.2 s between shots (20 ticks). VERIFIED: rig shots at frames 300/320/340/360 at
  100 fps. The sources imply 0.15 s (0.2 cycle minus a 0.05 adjustment); the binary measured
  0.2 s, binary wins. The old port used 0.15 s (`rpm: 400`).

## Open question for the fidelity judge

The earlier glock accuracy captures (`test/glock-harness.test.ts`) have 8 shots fired 17 ticks
apart with the spread growth matching dt = 0.17 s per shot. That sits oddly with a 0.2 s cycle (a
17-tick tap would be blocked). The captures only constrain spread and accuracy per shot, so those
tests now clear the cycle gate before each call and keep their recorded values. Which cadence the
rig really ran is not resolved here.

## Evidence

`packages/sim/test/glock-burst.test.ts`: toggle and 0.3 s gate; burst of exactly 3 on consecutive
ticks (within 30 ms); semi single shot with next press blocked at +19 ticks and allowed at +20; rig
frames 300/320/340/360; 0.5 s taps give 5/5 full bursts; no second burst inside the gate; ammo use
and short magazine; toggle back to semi; USP unaffected; game-loop shot events and weapon switch
dropping a burst. Mutation checks (rounds 3 to 2, spacing, cycle, toggle gate) each fail tests.

Not covered here: a HUD indicator for the current mode (the snapshot does not carry it yet).
