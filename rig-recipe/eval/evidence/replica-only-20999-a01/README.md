# Replica-only control 20999-a01: verified input-boundary evidence

A single non-slate attempt on December 11, 2026, under the independently frozen plan. Tested source `1542c6eea99cc477ab3ec68f9cba2da2b086586d`, tree `a82bdfcafb7c275a917535b96cc8c787ed77911a`. The producer ran once; its own exit/outcome was not used as proof. Nothing in this record authorizes a rerun.

## Independent offline review

The independent reviewer rehashed all four originals and verified the source tree and wrapper/launcher bytes. Node and tsx executable checks were done by the executor in the path-bound checkout; the independent reviewer did not have those executable bytes. The independent reviewer used the pinned `verifyReplicaCapture` and a separate structural parse. Both verified all 12 captured packets were byte-identical to frozen inputs, and found 60 unique accepted, freshly dequeued and applied command chains with no drops. Baseline: 12 alternating T/CT slots mapped one-to-one, server tick 1, lastSeq 0 and empty queues. Applied ticks 1–5; five actual step records end at tick 6 with no events, `command-cap`, no winner, and all 12 final queues empty. Raw stream contains 199 records plus header and trailer. No discrepancies. The producer's sealed/no-problem report is consistent but not relied on.

Scope: replica input/evidence seam in this one bounded setup only. This does not establish producer provenance beyond the pinned bytes, phase/setup or freeze behavior, native armor or survivor behavior, authoritative native attribution, cross-platform parity, paired-launch readiness, or hours. Zero hours counted.

## Source artifacts and redactions

`producer.jsonl` and `producer-outcome.json` are exact immutable originals. The exact frozen plan and held invocation are retained in the private review record. The repository copies replace executor-local checkout, plan and output paths only; the frozen packet base64, digests, inputs and source/tool pins are unchanged. The historical invocation status field describes the pre-run record, not whether the subsequently authorized run happened. `ORIGINAL_SHA256.txt` pins the original private bytes; `SHA256SUMS` pins the repository bytes. The review's repro computed the raw capture SHA separately from any row or packet digest.
