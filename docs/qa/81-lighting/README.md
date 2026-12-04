# #81 lighting QA shots (fixed build, 45-degree sun)

Build HEAD of feat-81-lighting, `?shadowQuality=low|off`, 1280x720, practice mode from spawn, yaw 90 (staircase + statue view).

- `shadows-on.png` / `shadows-off.png` — same-build on/off pair at the ruled
  tuning (sun elevation 45 degrees, SUN_INTENSITY 2.2, AMBIENT_SKY 0.18, floor
  lightened). 22.6% strong-diff pixels (>12/255 per channel), spread across the
  whole scene below the horizon: lit floors now render mid-green and cast
  shadows drop to the ambient-only tone, so the pair differs in the tens of
  percent as the re-review requires.
- `yaw0.png` / `yaw90.png` / `yaw180.png` — spawn yaw sweep at the same tuning.

History: the first on/off pair (commit 51e340d era) predated the sun-target and
frustum fixes; its 72% diff claim was wrong (reviewer measured 47%, then 0.002%
on a same-build re-shoot) and the shots showed sun-facing faces going uniformly
dark. Those shots were replaced; the pair above is the current evidence.

Open: a walked close-up of statue/sandbag shadows on lit floor (plus a bot
shadow) is still to come; walking there takes ~8s under bot fire.
