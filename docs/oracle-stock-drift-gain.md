# Stock view drift: fitted gain against the source term (UNEXPLAINED)

Status: UNEXPLAINED. View drift is not visible in the stock data as the source predicts. Sim must not port the drift term until the gain is known. Label: VERIFIED-measured on rig build f14d86f6, r1-r8. Rerunnable: `stock-rerun/drift_gain.py.txt` on committed files, output `drift-gain-output-r1-r8.txt`. Follows `oracle-stock-view-drift.md` (#745).

## Prediction ([R] source read, judge)
`cs_bot_update.cpp:165-174` (non-aiming Upkeep branch) adds 2.0 deg x BotCOS(33 x time) to m_lookYaw and 2.0 x BotSIN(13 x time) to m_lookPitch every Upkeep (1/30 s). BotCOS and BotSIN take degrees (bot_util.cpp:624-629), so the phase moves 33 deg/s (period about 10.9 s) and the yaw target sweeps up to about 60 deg/s; the view spring follows (snap inside 1 deg, cs_bot_vision.cpp UpdateLookAngles). Predicted stationary |dyaw| per 41 ms command: about 1-2 deg median. Observed in #745: 0.04 yaw, 0.01 pitch, a gap of 30x or more.

## Check
Series: stationary (under 10 u/s), alive, no enemy visible, not engaged, continuous DUZCMD commands 20-80 ms apart, length at least 5 s, t30..150, runs r1-r8. 19 series qualify (the rule asked for 3; all are listed and summarized). Per series, least squares of dyaw per command on x = 2 cos(33 deg t) x (dt / 0.033 s) and of dpitch on 2 sin(13 deg t) x (dt / 0.033 s): fitted gain g (1 = the source term is present as predicted, 0 = absent) with its standard error. Also a free-phase fit of dyaw on cos and sin of 33 deg t (amplitude, R squared). Look-state is the DUZST state nearest in time (mode over the series).

## Result
- Yaw gain over 19 series: median -0.02, mean -0.06, sd 0.46 across series; 8 of 19 have |g| under 0.2. Per-series standard errors 0.04-0.38. The three longest series (r4 bot 9, 18.2 s, 440 commands; r6 bot 4, 13.2 s; r2 bot 4, 12.4 s) give g = -0.87 (se 0.14), 0.12 (0.07), 0.36 (0.18).
- Pitch gain over 19 series: median -0.01, mean 0.01, sd 0.10; 18 of 19 have |g| under 0.2.
- Free-phase yaw fit: median amplitude 1.05 deg per command but median R squared 0.025: the fit is noise and burst dominated, the 33 deg/s tone does not explain the variance.
- A signed gain of about 1 is not seen in any series. The two series with |g| near 0.9 have opposite signs (r4 bot 9: -0.87; r6 bot 7: +0.93, se 0.30), so they are not a consistent presence.
- Look-state of the series: 18 Hide, 1 InvestigateNoise (r5 bot 1). No Idle series reaches 5 s stationary. Held positions in Hide are the stationary population, so this test covers Hide only.
- Median |dyaw| per command in these series is 0.03-0.05 (one outlier series 0.63, r5 bot 11).

## Reading and open row
Gain is close to 0 in Hide, not 1. Candidate explanations (none tested): the Hide state resets the look target each Update (SetLookAngles) so the drift is cancelled; the logged `va` is read before the Upkeep change; the rig build. Row: "view drift not visible in stock data, source says 60 deg/s sweep": UNEXPLAINED, no bar. A test outside Hide (a bot standing still in Idle or InvestigateNoise, or a forced scenario with the look state set) is needed to decide; no stock series for it exists in r1-r8 at 5 s. Sim must not port drift until the gain is known.
