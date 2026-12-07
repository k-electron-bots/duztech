# Stock carried primary per life (r1-r8, ReGameDLL on retail HLDS, aim_duztec)

Script `packages/sim/test/fixtures/oracle/stock-rerun/loadout/loadout.py.txt`, output `loadout.out.txt` / `loadout.json`. MEASURED from DUZS rows (W = active weapon). Run: `python3 loadout.py /tmp/stall-rerun2-r{1..8}.log`.

## Definitions
- Life = consecutive alive DUZS rows for one bot (deduped by (id,t)); lives under 5 s alive are dropped. Sample unit = life, clustered by run.
- Carried primary = the non-pistol, non-knife, non-grenade, non-C4 weapon with the most active seconds in that life; else `none (pistol only)`. Pistol is reported separately.
- Round index = life-start clusters (new round when a life starts more than 5 s after the previous start). 4-6 rounds per run.
- Karim's exemption covers buy actions, not this resulting loadout. Money per round is not logged; round 1 vs later is observed, not derived.

## n
T: 165 lives (17-25 per run). CT: 216 lives (18-32 per run). 8 runs.

## Pooled (descriptive) with per-run range
T: m4a1 17.6% (9.5-28.6), none 13.9% (0-29.4), mac10 12.1% (4.8-20.8), m3 9.1% (4.8-16.7), mp5navy 8.5% (0-15.8), galil 8.5% (0-19), p90 7.9% (0-19), ak47 6.1% (0-16), ump45 5.5%, sg552 4.2%, xm1014 3.0%, m249 1.8%, scout 1.2%, awp 0.6%.
CT: none 28.2% (17.2-38.9), mp5navy 14.4% (5.6-20.7), tmp 13.0% (4.3-28), m3 10.2% (3.3-16), m4a1 8.8% (3.4-16.7), p90 7.4%, famas 6.9%, ump45 6.0%, awp 1.9%, xm1014 1.4%, scout 0.9%, aug 0.5%, sg550 0.5%.
Per-run rows for each team are in `loadout.out.txt`.

## Pistol carried
T: glock18 98.2%, deagle 1.2%, p228 0.6%. CT: usp 100%.

## Round 1 vs later rounds (pooled lives; they differ)
| team | group | n | split |
|---|---|---|---|
| T | round 1 | 47 | m4a1 51.1%, none 44.7%, mac10 4.3% |
| T | later | 118 | mac10 15.3, m3 12.7, mp5navy 11.9, galil 11.9, p90 11.0, ak47 8.5, ump45 7.6, sg552 5.9, xm1014 4.2, m4a1 4.2, m249 2.5, scout 1.7, none 1.7, awp 0.8 |
| CT | round 1 | 47 | none 68.1%, m4a1 23.4%, awp 8.5% |
| CT | later | 169 | mp5navy 18.3, none 17.2, tmp 16.6, m3 13.0, p90 9.5, famas 8.9, ump45 7.7, m4a1 4.7, xm1014 1.8, scout 1.2, aug 0.6, sg550 0.6 |

So the none share and the primary mix depend on round: round 1 is mostly pistol-only or m4a1/awp; later rounds are mostly SMGs and shotguns. A sim draw should be per round class (round 1 vs later), not one pooled table. Round-1 n is 47 per team (8 runs), so round-1 percentages carry about +-7 points of sampling error.
