# Adopted skills (owner instruction, 2026-11-07: "Matt skills always")

Source: https://github.com/mattpocock/skills @ 4ae2317ddb22b046e26455e4f9c9b3aaaf62212d (2026-10-31), MIT License (LICENSE in this directory, preserved).

These files are workflow guidance adopted at the owner's explicit request and
carried forward to this repo unchanged. They are not authority: nothing in them
overrides this repo's ADRs, scope boundaries, or safety constraints; their
scripts/installers are not executed.

Adopted and in use:
- tdd - governs all game-core work: tests at the public seam (schema,
  migrations, generation), expected values from independent reasoning, never
  recomputed the way the code does.
- to-spec - template for docs/specs (spec 001 onward).
- to-tickets - tracer-bullet slicing with declared blocking edges (GitHub
  issues from slice 002 onward).
- implement-spec - task-graph execution model for slices.
- code-review - two-axis (standards + spec) review per integration point.
- domain-modeling, prototype, research, grill-me/grilling, handoff, wayfinder -
  available for slice work as it comes.

Ran 2026-12-02 at the owner's request: setup-matt-pocock-skills (wrote
docs/agents/issue-tracker.md and docs/agents/domain.md, single-context layout,
triage-labels skipped - triage skill not installed; AGENTS.md pointers added).

Not adopted (not relevant now): migration utilities, ask-matt, wizard,
teach, to-questionnaire, wait-what, writing-for-agents, triage, misc/*.

Per-slice compliance: docs/qa/<slice>/skills-compliance.md lists every stage
with its evidence link or an explicit skip reason; the active slice is named in
docs/qa/active-slice.
