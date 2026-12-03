# Skills compliance - slice 2c (USP, issue #4)

Pipeline per skills/ADOPTED.md "Standing pipeline".

| Stage | Status | Evidence |
| --- | --- | --- |
| grill-me | done upstream | cycle-2 grill (see docs/qa/2a-harness-generalization/skills-compliance.md) |
| to-spec | done | docs/specs/003-cycle2-guns-movement.md, slice 2c |
| to-tickets | done | issue #4 |
| implement-spec | done | branch slice-2c-usp; implemented from the issue #4 harness record and spec 003 only, no re-measuring |
| tdd | in use | packages/sim/test/usp-harness.test.ts: acc curve, floor and recovery, per-stance cone tables for both modes, damage and floor step, 15-tick semi cycle and held trigger, 3.0 s toggle, flat punch accumulation. Spawn pistols pinned in game.test.ts |
| code-review | pending | independent reviewer on the PR |
| pr | pending | PR body from the pr skill |
| retro | pending | after merge |

Open items: reload 2.7 s is now VERIFIED (270 frames); maxspeed 250 stays [R] (not measurable on fake clients); recorded damage rows at distances and the "Blue spawn west" side assertion depend on the ticket #3 team flip (slice 2b) and are not in this slice's tests.
