# Skills compliance - slice 2f (wall penetration, issue #5)

Pipeline per skills/ADOPTED.md "Standing pipeline".

| Stage | Status | Evidence |
| --- | --- | --- |
| grill-me | done upstream | cycle-2 grill (see docs/qa/2a-harness-generalization/skills-compliance.md) |
| to-spec | done | docs/specs/003-cycle2-guns-movement.md, slice 2f |
| to-tickets | done | issue #5 |
| implement-spec | done | branch slice-2f-wall-penetration; implemented from issue #5 (harness record comment 7376842580, reference table comment 7376938972) and spec 003 only, no re-measuring |
| tdd | in use | packages/sim/test/wallpen-harness.test.ts quotes the recorded chain and negatives at traceShot / computeDamage on the real arena, plus a game-seam test. Mutation-checked: concrete dmgMod 0.6, dropping the post-wall truncation, the pen-count boundary, and the entry jump each fail tests; the distance budget is pinned by a test; unwiring penetration or the path in game.ts fails the game test (exact recorded 14) |
| code-review | pending | independent reviewer on the PR |
| pr | pending | PR body from the pr skill |
| retro | pending | after merge |

Slice 2f outcomes: see "Slice 2f" in docs/adr/0004-fidelity-ledger.md.

Open items, stated plainly:
- Only concrete 0.5 is measured. The rest of the material table is [R] and unmeasured on this map; wood power decay is an UNVERIFIED fail-safe placeholder (0.25, unreachable in-game).
- Ammo penetration power and distance are recalled [R]; only the resulting 8u concrete jump for 5.56mm was measured.
- Thick-concrete negative accepted via BSP geometry and chain math (no same-level shot exists).
