# Measured sim outputs (MEASURED, not parity claims)

Default profile, 12 bots, live notice, real cadence, ticks 3000-15000, seeds 1-20. No tuning.

- `f10-sim-score-4c49075.json`: F10 fire-cause scoring of the sim (`counters` per seed, `res` from scoreRuns). Taken on main 4c49075 with `test/f10-sim-score.test.ts`.
- `stationary-share-4c49075.json`: stationary share, per seed and per bot (thresholds 5, 10, 20 u/s), `test/stationary-share.test.ts`. Pooled <10 u/s 0.371; bar 0.30-0.45 met.
- `stationary-share-fb2c173.json`: older head, superseded, history only.

## F10 result: FAIL against the a-priori bar

Bar: F10off share 8.0-12.0% (stock 10.0% renormalised to F-class). Sim: 3.2% pooled (per-seed mean 3.2, sd 0.7, range 2.2-5.3; cluster (seed,bot) mean 3.5, SE 0.2). Gate-mismatch counter 0.

| cause  | sim pooled % | sim per-seed mean (sd) | stock renormalised %  |
| ------ | ------------ | ---------------------- | --------------------- |
| F3     | 47.1         | 47.3 (3.7)             | 41.5                  |
| F13    | 30.4         | 30.4 (2.7)             | 37.2                  |
| F7     | 11.2         | 10.9 (3.7)             | 6.9                   |
| F4     | 7.4          | 7.5 (1.9)              | not in the stock list |
| F10off | 3.2          | 3.2 (0.7)              | 10.0                  |
| F8     | 0.7          | 0.7 (0.5)              |                       |

Per-seed F10off %: 3.9 3.2 2.8 3.6 2.2 3.5 3.2 2.4 3.6 2.2 3.5 5.3 2.8 2.9 3.4 2.8 2.6 3.2 3.7 3.7.

F10off split (sim vs stock C 67.2 / B 25.4 / D 6.4): B 15.4, C 41.1, D 32.2, E 11.1, noON 0.2. View error median 16.2 deg at 400-799 u (stock 13.5).

Open question, not a cause claim: F4 (attack-delay gate) is 7.4% of sim visible time and absent from the stock list. Whether it takes time that stock spends in aim is not established.

Basis: vis = wasEngaging && recogOk (reaction-queue stand-in), so sim visible seconds are not stock one for one; only F-class shares are compared. N1-N4, F0 and F6 have no sim counterpart (zero by construction, not a pass). The exitCode fallback maps any unexplained non-fire to code 10, so F10off is an upper bound on aim-caused non-fires.
