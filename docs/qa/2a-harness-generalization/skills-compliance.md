# Skills compliance - slice 2a (harness generalization, issue #1)

Pipeline per skills/ADOPTED.md "Standing pipeline". Each stage: evidence or skip reason.

| Stage | Status | Evidence |
| --- | --- | --- |
| grill-me | done | Cycle-2 grill opined 2026-12-02; owner scope decisions recorded in commits ea36c91 (guns-only set, no buy store) and 99327e1 (USP in scope, spawn pistols Blue=USP/Red=glock). Measurement doctrine: source-first, harness-confirmed, harness wins on conflict. |
| to-spec | done | docs/specs/003-cycle2-guns-movement.md (commit cf564bd) |
| to-tickets | done | GitHub issues #1-#5 with native blocking edges (this slice = #1) |
| implement-spec (fresh-context agent) | done (adapted) | Harness built by the orchestrator across Dec 2-3 as private tooling per this ticket's direct assignment; no repo code lands, so no fresh-context agent was spawned. Acceptance evidence on issue #1 (2026-12-03): glock re-run set (chest/stomach/legs) reproduces all verified glock values within rounding. |
| code-review | done (adapted) | Harness outputs reviewed downstream by the reviewer agent while consuming the 2g CSV batches; parser and header defects found in review of run artifacts were fixed same-day (2026-12-03). |
| pr | n/a | Private tooling; nothing to merge. Repo-side artifacts (spec quotes, this note) land as normal commits. |
| retro | pending | folds into the cycle-2 retro |

Notes: the measurement harness itself is private tooling and stays out of the
repo (issue #1 standing rules); this slice's compliance evidence references
only repo artifacts.
