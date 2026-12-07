# Oracle spawn / non-spawn stand and jam baselines (proposed bars, judge to ratify)

Provenance: computed only from the raw oracle samples (packages/sim/test/fixtures/oracle/jam-stand/samples-*.txt, 12 runs, Default profile bots, window t=30..150 s), by scripts/oracle-jam-stand-partition.py. No sim output is used. Written before any further sim run. Same window rule as docs/oracle-jam-stand.md; spawn rooms use the same boxes as the sim sampler (z<-20, x -1200..-1000 y -900..-500; x -2400..-2200 y -900..-400).

Output (also saved as oracle-partition-output.txt):
- Spawn windows S: stand 0/306, jam 0/306. Rule of three: 95% upper bound about .0098.
- Non-spawn windows O: stand 52/5628 = .0092 (mean of runs .0091, SE .0025), jam 10/5628 = .0018 (SE .0008).
- Stand O by time (rig clock, not round phase): t30-60 .0178, t60-100 .0064, t100-150 .0037.
- The oracle cannot split out polite waits (no polite flag in the DUZJ rows), so oracle O is the all-in figure and is compared with the sim's all-in O, not its non-polite O.

Limits: only 306 spawn windows (5% of windows, since oracle rounds run about 127 s and the rig clock is not round phase), so S is weak evidence. The rig clock bins are not matched to round phase; the round-start tick is not in the DUZJ rows.

Proposed bars, fixed now:
1. Port non-spawn stand O (all-in) <= main's .0158 on the same seeds (judge's merge rule), reported against oracle .0092 +- .0025. Main O is already +2.6 SE over the oracle; this is a known gap owned by round length and fire exchange, not by the port.
2. Port spawn-window stand S <= .0098 (oracle S upper bound). Port S measured .0172 and main .0006, so the port fails S as it stands.
3. Jam O <= main's .0052 within 2 SE; oracle .0018.
