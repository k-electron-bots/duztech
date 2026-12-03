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

## Standing pipeline (owner directives 2026-12-02 23:31-23:33, verbatim order)

Every new thing implemented runs this cycle:

1. **grill-me** (grilling skill) initiates it: relentless interview, design
   tree, rounds with recommended answers. Facts are found by the agent, never
   asked of the owner; only genuine decisions go to the owner.
2. **to-spec** turns the opined grill into a spec (docs/specs).
3. **to-tickets** slices the spec into tickets (GitHub issues, blocking edges).
4. **A new agent with fresh context implements the spec** (requested from the
   orchestrator's parent per slice).
5. **code-review** at the integration point, then the **pr** skill for the PR
   body; implementation lands via PR + merge (not direct pushes to main).
6. **retro** after the merge; findings become checks/standards/docs.
7. Start the next grill - again with fresh-context agents. Rinse repeat.

Every stage of every cycle runs in a fresh-context agent. The orchestrator
carries state between cycles through this repo (specs, ADRs, tickets, retro
notes).

**Architecture cadence** (owner, 23:33): every few features, run
improve-codebase-architecture - in this vendored set that is a grill-with-docs
session using the codebase-design vocabulary, ending in ADR/GLOSSARY updates
and refactor tickets. Run at a natural merge boundary after every ~3 shipped
feature cycles.

**Demo videos** (owner, 23:35, verbatim: "Oh and demo video captures with
explainers for the dev vlog"): every cycle ships with a narrated demo video
(desktop and mobile where relevant, real dev environment) plus explainer
content for the dev vlog. Part of done for each cycle, same as merge + retro.

**Cycle-2 scope** (owner answers, 23:35 and 23:48): guns only (knife and
grenades deferred to a later cycle); 23:48, verbatim: "No buy store for now.
Just perfect the guns that duztec comes with" - no buy menu, no loadout
setting, no access-path work. Cycle 2 guns: glock (done), USP, M4A1, AWP (USP
added 23:50, owner: reference spawn pistols are Blue = USP, Red = glock);
the other 20 firearms are parked (measurement tables stay, no cycles spent). Movement
work (walk scaling, stairs, edge friction, ledge-duck, duck view curve, bhop
cap) is unaffected: "every movement" stands.
