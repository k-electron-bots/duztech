# Skills compliance - slice 2b (M4A1 + AWP + team-side flip, issue #3)

Pipeline per skills/ADOPTED.md "Standing pipeline". Status: implementation complete, PR open for independent review; merge, dev deploy and retro follow.

| Stage | Status | Evidence |
| --- | --- | --- |
| grill-me | done upstream | cycle-2 grill (see docs/qa/2a-harness-generalization/skills-compliance.md) |
| to-spec | done | docs/specs/003-cycle2-guns-movement.md, slice 2b |
| to-tickets | done | issue #3 |
| implement-spec | done | branch slice-2b-m4a1-awp; fresh-context implementer from spec 003 and issue #3 only |
| tdd | in use | m4a1-harness.test.ts and awp-harness.test.ts quote the recorded values; mutation-checked: changing the accuracy divisor boundary, the stand-set cap, the zoom cooldown or the zoomed maxspeed fails a test |
| code-review | pending | independent reviewer on the PR (builder does not merge) |
| pr | pending | PR body from the pr skill |
| retro | pending | after merge |

Slice 2b outcomes: see "Slice 2b" in docs/adr/0004-fidelity-ledger.md.

Open items, stated plainly:
- Follow-up (verify-tags PR): the m4stand recording is now quoted and replayed tick for tick (shot-frame and decay rows); reload 3.05 s and the duck/move/air kick sets flipped to VERIFIED from the builder's corroboration (issue #3 comment 7375418049).
- Still [R]: M4A1 maxspeed 230 (not measurable on the rig).
- AWP re-zoom restores the zoom held at the shot (source: restore fov = m_iLastZoom). Pinned on the rig (awprezoom-20261203, issue #3 comment 7375483493): zoom 40, zoom 10, shot, restore to fov 10 after exactly 146 frames; replayed in awp-harness.test.ts.
