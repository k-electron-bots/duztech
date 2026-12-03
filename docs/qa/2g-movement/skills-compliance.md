# Skills compliance - slice 2g (movement, issue #2)

Pipeline per skills/ADOPTED.md "Standing pipeline". Status as of the first batch of recordings.

| Stage | Status | Evidence |
| --- | --- | --- |
| grill-me | done upstream | cycle-2 grill (see docs/qa/2a-harness-generalization/skills-compliance.md) |
| to-spec | done | docs/specs/003-cycle2-guns-movement.md, slice 2g |
| to-tickets | done | issue #2 |
| implement-spec | in progress | branch slice-2g-movement; fresh-context implementer from recorded CSVs only |
| tdd | in use | each behavior lands as a replay of a recorded trace (packages/sim/test/movement-harness.test.ts), mutation-checked: changing WALK_MULT, jump speed/air cap, or the view curve fails the replay |
| code-review | pending | before merge |
| pr | pending | PR body from the pr skill |
| retro | pending | after merge |

Slice 2g progress:
- Done from recordings: walk-key (forward), diagonal command accel, jump/air/landing recovery, duck view-height curve, bhop sweep (cap is the reference's mega-bunny clamp, ported as measured and renamed).
- Waiting on recordings: stairs on real hulls, edge friction, ledge-duck cases, clean open-floor diagonal.

The measurement harness is private tooling and stays out of the repo; evidence here is repo artifacts only.
