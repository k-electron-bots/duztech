# Skills compliance - slice 2g (movement, issue #2)

Pipeline per skills/ADOPTED.md "Standing pipeline". Status: implementation and review complete; merge and retro follow.

| Stage | Status | Evidence |
| --- | --- | --- |
| grill-me | done upstream | cycle-2 grill (see docs/qa/2a-harness-generalization/skills-compliance.md) |
| to-spec | done | docs/specs/003-cycle2-guns-movement.md, slice 2g |
| to-tickets | done | issue #2 |
| implement-spec | done | branch slice-2g-movement; fresh-context implementer from recorded CSVs only |
| tdd | in use | each behavior lands as a replay of a recorded trace (packages/sim/test/movement-harness.test.ts), mutation-checked: changing WALK_MULT, jump speed/air cap, the view curve, the bhop cap, EDGE_FRICTION, or the release-frame duck scaling fails a replay (EDGE_FRICTION_DROP is not constrained by any recording, tagged [R]) |
| code-review | done | independent review of PR #6: approve with non-blocking follow-ups (posted as a comment review) |
| pr | pending | PR body from the pr skill |
| retro | pending | after merge |

Slice 2g outcomes (all from recorded traces, all in ADR 0004):
- VERIFIED and ported: walk-key (forward), diagonal command clamp, jump/air/landing recovery, duck view-height curve and eye heights 53/30, bhop cap (the reference's mega-bunny clamp, kept and renamed), edge friction (new), duck release-frame scaling (fixed), stairs (sim hull already matches).
- Not recorded, left UNVERIFIED: duck-walk off a ledge, a blocked unduck under a low ceiling, edge friction at other speeds/angles and when ducked, the reference client's diagonal walk command shape.

The measurement harness is private tooling and stays out of the repo; evidence here is repo artifacts only.
