# containment-cell: FireBullets3 penetration-jump into player hitboxes (nearer-entry supersession vs containment) (2026-12-08, cs.so 8d4c461eb157adbb7efec86fad23b69d)

Purpose: measure on the oracle (ReGameDLL source build on retail HLDS, map aim_duztec) what registers when a wall penetration jump puts `vecSrc` INSIDE the victim's expanded hitbox volumes while a nearer box presents an entry face. Closes the sim #929 containment-port circularity item with engine numbers. Rig setup: stream-driven fake clients; bot_add creation, AI skipped under DUZ_DUEL, no bot AI. Weapon state set and recorded (DUZSETUP lines in each log). Patch: committed `../rig-duel.patch.txt` unchanged (8d4c461e hunks, nothing new). Map: aim_duztec.bsp md5 d7acceed15d31d80285eb400c5ebc435 (see `../aim-duztec-entlump/`).

Wall: `DUZ_BRUSH=x,y,z,dx,dy,dz` = rig-only runtime `info_target` (ent 137, classname duz_brush, SOLID_BBOX, MOVETYPE_NONE) = a physical obstacle that is penetrable through the ENTITY branch of FireBullets3: penetration power forced to 42 and damage/distance modifier 0.75 [R cbase.cpp:1452-1460]; jump `vecSrc = tr.vecEndPos + vecDir*power` [R cbase.cpp ~1470]. All shots: seed-pinned unscoped spread (seed=1, x=-0.7593079 y=0.0934448), aim corrected by the DUZFB offset so the pre-wall ray lands on the design point (1 iteration, MEASURED). Analyzer: `ce-an.py.txt` (`show`, `rep`, `probe`; exact string compare, nothing widened). Out csv column 3 (time) excluded in all comparisons; out row counts drift 1 row with wall clock between reruns (common rows compared).

## Headline results (MEASURED, n=2 where stated)

| run | weapon | pose source | wall entry dist | post-jump src | registered | dist / frac | dmg |
|---|---|---|---|---|---|---|---|
| ce-g-awp r4, r4b | awp | LIVE GAIT (victim walks backward, gaitseq=4 at hit) | 124.02 | (-1964.0238,-985.0073,-22.0307) inside chest cluster | hg=4 (left arm) entry SUPERSEDES containment, pen=2 | 4.26411 / 0.0007047 | 84 |
| ce-ak r1, r2 | ak47 (power 39, forced 42 by entity branch) | standing, epoch B | 127.85 | (-1960.3141,-992.9055,-18.6728) | hg=2 containment-only at WORLD fraction, damage applies, pen=1 | 998.63190 / 0.1651146 | 24 (base 36, dmgpre 26) |
| ce-a-awp r2 | awp | standing, epoch B | 127.61 | (-1960.2340,-992.9067,-18.6765) | hg=2 containment-only at world fraction, pen=2 | 996.63562 / 0.1647796 | 83 |

- Same geometry, same src (byte-identical to all printed digits, ce-a r1 vs r2), DIFFERENT registration depending only on the victim's pose at the hit: epoch A (ce-a r1, n=1): hg=4 supersession dist 10.79318 frac 0.0017845 dmg 84; epoch B (ce-a r2, n=1 here, same registration as ce-ak): hg=2 containment-only. Both are real engine behaviour. A sim that treats any-box containment as a hit-at-fraction-1.0 false-misses the supersession case; a sim that drops containment misses the containment-only case.
- Damage applies indoors on containment-only registration (frac = world fraction, `tr.flFraction != 1.0`); frac 1.0 (no damage) only arises into open air, unreachable in these cells.
- ce-g is the headline fixture: velocity-driven pose (`DUZPOSE` at hit: gaityaw=360.00000 blend0=128 blend1=127 seq=33 gaitseq=4, victim org (-1965.0490,-987.9900,-27.9688)), EPOCH-ROBUST. Entity-branch 0.75 modifier visible: base 115 * rm 0.99 * 0.75 -> dmgpre 85, dmgpost 84.
- ce-g iteration evidence (n=1 each, NOT repeatability-measured): r2 (wall x=-2006.68) src 0.41 short of the stomach entry face -> hg=2 entry dist 0.41126 dmg 84; r3 (wall x=-2007.38) -> hg=2 entry dist 1.11142 dmg 84; r4 (wall x=-2005.98) crosses into containment -> hg=4 supersession. Earlier ce-g iterations (wall hit but victim not in lane, shot at wrong row) not committed; their stream files were overwritten.

## Repeatability (n=2, exact compare via `ce-an.py.txt rep`)

- ce-g r4 vs r4b: DUZ marker lines 140/140 IDENTICAL (t= and anim `frame=` stripped; frame differs per run 99.55 vs 27.55, pose/boxes unaffected); out1 and out2 byte-identical on all 262 common rows.
- ce-ak r1 vs r2: marker lines 139/139 IDENTICAL; out2 byte-identical (261 common rows); out1 has 4 differing SHOOTER rows (80, 81, 195, 196): flags bit 8200<->8712 and vz -4/0 = spawn-landing micro-frames from real-frametime engine physics, before and after the shot, registration untouched. n=2 claim scope: registration rows + DUZHITF byte-identity, not full out1.
- ce-p2 r1 vs r2: DUZPRB lines 16/16 IDENTICAL; out2 byte-identical; out1 4 shooter rows (80, 81, 196, 197), same class as above.

## Epoch fragility (standing-victim fixtures): READ BEFORE RE-LANDING

The standing onehanded-idle victim (seq 19) is in one of two poses at the shot, depending on the epoch the run lands in (cause NOT isolated, backlog; INFERRED to be a clock/anim-phase effect, no evidence beyond the two attractors below):
- epoch A (ce-a r1, ce-b r1, ce-p1; all n=1 and committed before ~2:51 AM): `DUZPOSE` at hit gaityaw=-54.83242 blend0=50 blend1=127 seq=19 gaitseq=1 ang yaw 0.0000.
- epoch B (ce-a r2, ce-ak r1/r2; ~3:01-3:03 AM): gaityaw=-175.10809 yawmod=0.05000 blend0=134 blend1=127 ang yaw 180.0000.
Within an epoch the harness is deterministic to 8 printed digits; across epochs the SAME env flips attractor. Standing-victim registration rows are therefore semantic evidence, n=2 within the committing epoch only (ce-ak pair, ce-p2 pair); byte-re-landing requires the same attractor. The setup-time pose (`DUZPOSE0`) is identical in both epochs (gaityaw -54.83242), so it does not identify the epoch; the at-hit `DUZPOSE` line does (ce-p runs fire no shot, so their epoch is INFERRED from registration: p1 matches A, p2 matches B). Live-gait (velocity-driven pose) fixtures like ce-g are epoch-robust and the preferred pattern.

## Per-case detail

- ce-a-awp (A mirror, case-A static geometry): shooter (-2129.99,-992.90,-27.9688), victim USP standing (-1964.99,-987.99,-27.9688), wall DUZ_BRUSH=-2002.24,-996.90,-22.60,4,8,12, v_angle pitch 3.03830 yaw -3.52530, btn rows 150-165, DUZ_HBDUMP=155. r1 epoch A n=1: wall entry 127.61, jump 42, src (-1960.2340,-992.9067,-18.6765), hg=4 dist 10.79318 frac 0.0017845 dmg 84. r2 epoch B: hg=2 as in table. Victim stream `idle.in2.csv` (INFERRED same file for r1; r1's stream file was not separately preserved).
- ce-b-awp (control B, epoch A, n=1, NOT repeatability-measured): shooter y -990.00, wall DUZ_BRUSH=-2006.30,-994.00,-23.60,4,8,12, v_angle pitch 3.54950 yaw -3.52740: wall entry 123.60, src (-1964.3127,-990.0082,-19.9704), hg=4 dist 12.08438 frac 0.0019970 dmg 84 (second geometry reproducing supersession).
- ce-ak: same wall/victim as ce-a, `DUZ_GIVE1=weapon_ak47`, spread 0.0055, v_angle pitch 2.62916 yaw -0.24135 (aim offset derived from a first ak47 run's DUZFB aim/right/up vectors; that first run's log is not committed). btn rows 150-152, DUZ_HBDUMP=149.
- ce-g: shooter (-2129.99,-985.00,-27.9688) awp, victim (-1930.99,-987.99,-27.9688) awp-armed, hp 9999, walking BACKWARD (fwd=-250 from stream row 89, `ce-g.in2.csv`), wall DUZ_BRUSH=-2005.98,-989.00,-25.20,4,8,12, v_angle pitch 4.25410 yaw -3.52970, btn rows 120-130 (fires t=201.2), DUZ_HBDUMP=119 (shot row minus 1; dump at the shot row is POST-HIT). Victim backs into the wall slab and stops after the shot. Damage taken applies the velocity modifier (vx -177.6 -> -14.9 at the hit row), post-hit rows only.
- ce-p1 / ce-p2 probes (no shooter fire; DUZ_PROBE=`ce-probe.txt` row 60; victim standing USP at (-1964.99,-987.99), probe src z -25.00):

| ray | ce-p1 (epoch A, n=1) | ce-p2 (epoch B, n=2) |
|---|---|---|
| line 3, up from (-1965,-987.99,-25) | ss=1 hg=2 frac 0.0003496 (entry) | ss=1 hg=2 frac 0.0003460 (entry) |
| line 4, +x | ss=1 hg=2 frac 0.0011117 (entry) | ss=1 hg=3 frac 0.1285362 = world fraction (containment-only) |
| line 5, -x | ss=1 hg=3 frac 0.0862999 = west-wall fraction (containment-only) | ss=1 hg=2 frac 0.0006944 (entry) |
| lines 0-2, down from x=-1830/-1850/-1800 z=-20 | no floor, void to z=-255.9688 (frac 0.0288048, hg=0) | same |

  The probe rows show the same pose-dependent flip at the trace level: which ray registers as containment-only vs entry swaps between epochs. Probe streams: `idle1.in1.csv` / `idle.in2.csv` (ce-p1's stream files INFERRED the same).
- Rig limitation found: `DUZHBB` bone angle fields read 0.00000 for all 53 bones (dump captures bone origins, not matrices), so offline rotated-box reconstruction from the dump is not possible. Engine prints (DUZHITF / DUZPRB) are the box truth; offline box-model scans mis-predict WHICH box registers (higher hitbox index beats a nearer lower-index entry: observed in a not-committed ce-a variant, hg=5 frac 0.165 beating the +10.79 arm entry; ce-b order-dependence n=1, accepted on [R] source + one measurement).
- Known named rig limitation (not isolated, backlog): IN_ATTACK2 zoom never engages on fake clients; all shots here are unscoped.

## Limits

n=2 only for ce-g, ce-ak, ce-p2 (scoped as above); ce-a r1, ce-b r1, ce-p1 are epoch-A n=1, not repeatability-measured. awp and ak47 only; one wall brush size (4x8x12); no ducked victim; no armor; no helmet. Registration rows carry no sim-vs-oracle verdict here (that is sim #929's differential test).
