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
- Tick-for-tick replay of per-shot punch rows needs the recorded CSVs, which stay out of the repo and were not part of the brief. The punch tests assert the recorded facts (first-shot kick, cap reached exactly at shot 6, lateral cap, flat AWP 2.0) rather than per-row values.
- [R] values still [R]: M4A1 reload 3.05 s, maxspeed 230, duck/move/air kick sets.
- AWP re-zoom restores the zoom held at the shot (last zoom). The issue text says "restores one step"; the two readings differ only when the shot was fired at fov 10.
