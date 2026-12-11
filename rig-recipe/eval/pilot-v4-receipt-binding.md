# Per-tick receipt binding, draft only

The fake lease verifies a receipt protocol, not engine execution. This draft specifies evidence for a later independent verifier. No runner, native code, rules or settings are changed here.

## Preserve source before comparing it

For each side and attempt, the runner must commit a manifest binding the source commit/tree, runner and recorder revisions, effective preset, engine/map/config/weights hashes, side and attempt IDs, 12-seat baseline, clock and normalization revision. Keep these artifacts separate: raw input bytes, producer capture bytes, receipt bytes, normalized rows and verifier results. Hash each exact byte stream independently, pin each to the side's manifest, and give the reviewer access to the preserved bytes. A field containing a digest is not sufficient evidence; the verifier must recompute it from the referenced bytes. Distinct side identifiers are necessary, not proof that either capture is real.

| Evidence | Independent source to preserve | Receipt binding |
|---|---|---|
| Start | Replica Room's server-side roster, lastSeq and empty queues at one attested tick; native pre-command actual equip/rules/phase capture | Side/attempt, source artifact digest and record ordinal; one-to-one slot, team and player identity, with no rebind after start. |
| Admission | Exact packet bytes before parse and native batch bytes; parser result and per-seat queue decision | `operation`, `beforeTick`, seat, byte range and digest, full accepted sequence and payload, rejected items explicitly. Receipt reconstructed from producer output, not copied from the intended packet file. |
| Consumption | Actual per-seat input consumed at the simulation boundary, with fresh/held/drop/coalesce status | `operation`, pre/post tick, seat and applied sequence, exact applied projection and digest. Prove the applied view/slot/motion/control payload, not only dequeued input or last accepted seq. Check expected translation against producer data. |
| Events and terminal | Engine-owned ordered event records at each step; first authoritative round end or cap evidence | `operation`, step tick range, producer event row ordinals and digest. For a partial batch, preserve unconsumed admissions and account only for the applied prefix. No observation after first terminal counts. |

Merkle trees or signatures are not needed to start this offline work. Prefer complete append-only native and replica capture files plus a manifest of exact byte digests and offsets. Record parser/recorder rejection reasons explicitly. For a revised normalizer, re-run against preserved original bytes instead of regenerating them. Reject references outside the side's manifest, duplicated ordinals, missing/extra event rows, substituted producer input files, mismatched per-tick receipts, and an admissible packet whose applied payload differs. Report partial, timed-out or invalid attempts without a completed paired outcome.

## Before live work

A separate review must approve (1) the private real adapter's exclusive step and admission authority, (2) in-process producer hooks with no production sink or scheduling effect, (3) strict per-kind event schemas and source binding, including the native inflictor ambiguity, and (4) the isolated read-only native setup/inventory/notice and freeze design with a new reproducible observer DLL pin. No live control without explicit approval. No stock-default change, pilot run, Stage 1 use or eval hours. The current fake-only lease and fixture-fed compiler do not prove real receipts, matching first-spawn state, freeze behavior or causal event attribution.

## Offline implementation slice

`packages/evals/src/pilot/private-replica.ts` owns its Room, private virtual clock and synchronous in-process admissions/step receipts. It exposes no underlying Room, listener, socket or production input route. Room's extra applied-input observation is optional and dormant without a sink. The adapter's sole test mocks Game; it does not exercise real startup, freeze behavior, networking, matching native settings or a real command acceptance run. Start here denotes a test-adapter boundary after one ordinary Room setup tick, not the still-unattested paired start.

`receipt-stream.ts` defines UTF-8 LF-terminated JSON Lines with `pilot-source/1` identity header, contiguous record ordinals, and documented end status/count/tick. A receipt uses a zero-based byte offset and exact row byte length including its LF, with SHA-256 for the row and whole stream. The verifier resolves refs only at record starts, rehashes pinned bytes and refuses swapped/reused streams and differing applied input. This is a narrow verifier: it does not yet validate full two-side event mapping, admitted command coverage against original packet bytes for every event, independent producer provenance or terminal origin independently of the raw capture. No real control has been run.
