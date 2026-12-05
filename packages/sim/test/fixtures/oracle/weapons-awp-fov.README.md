FOV trace logs for the AWP zoomfire and zoomreload captures (row 1.21).

The out CSVs carry no fov column. These logs are the DUZFOV lines (rig-side printf on every
pev->fov change: time, pev->fov, m_iFOV, pev->maxspeed) from a re-run of the committed
in.csv on the rebuilt rig (ReGameDLL 1f16a7f + regamedll-rig.patch, retail HLDS app 90,
aim_duztec.bsp md5 of the zip 82d3367a524a86ff01a9c204650784bf). The re-run's out CSVs are identical to the
committed out CSVs in every column except absolute time (col 3, start offset). The same
sequence was also seen live in the original 2026-12-05 session.

zoomreload: 90 (spawn) -> 40 (zoom press, row 200) -> 90 (scoped shot, row 300) -> 40 (restore after bolt)
            -> 90 on the reload press (row 460), maxspeed 210. Reload-while-zoomed lands on 90.
zoomfire:   90 -> 40 -> 90 (shot) -> 40 (restore after bolt).
Time column is absolute server time; compare transitions by row spacing, not value.

maxspeed in both logs: 210 at fov 90 (unscoped) and 150 at fov 40 and fov 10 (zoomed), read from pev->maxspeed on each fov change. See the raw .fov.txt files.
