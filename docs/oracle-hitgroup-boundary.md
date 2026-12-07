# Oracle vs sim hit-group boundary locations (follow-up to #759)

**PASS: 26 of 26 transitions within 2 u (23 interior + 3 bracketed top edges); max interior offset 0.57 u. Both swap mutants red.** Evidence: MEASURED-sim vs VERIFIED oracle fine sweep (#759, 181 cells, vb1 = 127 logged). Read-only run on existing data, no new capture. The #759 floor (10 kept cells per head, chest, stomach) is still NOT reached; this check does not replace it.

## Rule (a priori, from the judge)
For each (range, victim yaw) sweep (runs a and b merged, 6 sweeps; the 12 runs are 2 per sweep), sort cells by end z. Every oracle transition between adjacent samples with different groups (left/right collapsed) has z = the midpoint of the two samples. The sim's transition z for the same ORDERED pair is found by scanning the sim at 0.05 u steps from 3 u below to 3 u above the sample pair, with the lower sample's logged pose (gait yaw, b0, b1, frame, seq) and its ray (end x and y fixed, end z varied), and taking the group change nearest the oracle midpoint. Bar: at least 90% within 2 u. A transition the sim lacks or reverses counts as a mismatch. Harness bnd.test.ts.txt, analyzer an.py.txt, outputs bnd*.txt/json, scans *.json.gz (fixtures/oracle/hitgroup-sweep/fine/boundary/).
Top edges (last hit to no hit): bracketed only where the sweep has a miss. At 320 the oracle misses start above the last hit, so the oracle edge sits in [last hit, last hit + ~1 u] (1 u grid); offset = distance outside that bracket. At 800 every shot to the top aim sample (dz +28, end z about +23.5) hit, so no top edge is bracketed; those three rows are informational, not in the n.

## Result (n = 26)
| sweep | interior transitions | within 2 u | max abs offset |
|---|---|---|---|
| 320 yaw 0 | 4 | 4 | 0.44 |
| 320 yaw 45 | 5 | 5 | 0.32 |
| 320 yaw 90 | 3 | 3 | 0.29 |
| 800 yaw 0 | 4 | 4 | 0.38 |
| 800 yaw 45 | 3 | 3 | 0.57 |
| 800 yaw 90 | 4 | 4 | 0.17 |
Total interior 23 of 23. Bracketed top edges (320): 3 of 3 (head top yaw 0: sim 25.13, oracle bracket 25.21..~26.2, sim 0.08 u below the last oracle hit; yaw 45 and 90: chest top, sim 21.34 and 21.48 inside brackets 21.22.. and 21.25..). Lacking or reversed: 0. Full per-transition table: bnd.txt.
Unbracketed 800 top edges (informational): sim head/chest top 27.63 (yaw 0), 25.2 (yaw 45), 24.35 (yaw 90) against an oracle that never missed up to +23.5; no contradiction, no data.

## Mutants (local only, damage.ts restored byte for byte, git status clean)
| mutant | interior within 2 u | n=26 within 2 u |
|---|---|---|
| head <-> chest | 8 of 23 (15 lacking or reversed) RED | 11 of 26 |
| chest <-> stomach | 5 of 23 (18 lacking or reversed) RED | 8 of 26 |
Unlike the cell match bar, this check sees chest and stomach labeling.

## The two #759 mismatches
1. 320 yaw 0, end z +25.21, oracle head, sim no hit: the sim head top edge is at +25.13, 0.08 u below the oracle's last hit sample and at most about 1.1 u below the oracle edge (its bracket top). Inside 2 u. Not a defect by the judge's rule.
2. 320 yaw 90, end z +16.27, oracle arm, sim head: scan with that cell's pose gives sim groups: arms +2.45..+15.9, head +15.9..+16.7, arms +16.7..+19.45, chest +19.45..+21.35, none above. So the sim head box is a 0.8 u sliver inside the arm region (head z +15.9..+16.7, sample at +16.27 in the middle). The oracle's neighbors at +15.30 and +17.24 are arm in both. The oracle's arm/head boundary exists only at yaw 0 and 45 and 800, not here, so there is no boundary to be off by 2 u: the sim boundary check at this sweep (stomach->arms, arms->chest) is within 0.29 u. Not a defect by the judge's rule (>2 u). It stays a ledger defect-candidate n=1: the oracle sample grid (1 u, 1.94 u apart around it) cannot rule a sliver of that width in or out.

## Notes
- The #759 harness hgc.test.ts.txt had `Number(process.env.HGC_B1)`, which is NaN when unset; the reported #759 numbers were produced with the corrected form (b1 = logged vb1 unless HGC_B1 set). This PR fixes the committed file.
- Limits: standing pose, glock, the logged pose of the lower sample is used for the whole scan (frame varies per shot in the oracle: 15 to 78), end x and y fixed while z varies, left/right collapsed.
