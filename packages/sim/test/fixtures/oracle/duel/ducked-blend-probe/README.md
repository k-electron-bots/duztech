# Ducked-victim blend probe (rig keylines)

Probe rows from the rig (DUZ_PROBE at row 95 = the victim's duck intro frame 4), verbatim from the run logs, r1 of two
byte-identical replicates. Cells s5-l1 and s4-l4 of the Stage 1 capture, victim ducked, glock, urban.mdl.

CORRECTED SRC SIGN 2026-12-09 (judge order): the shifted rays were rebuilt at the corrected src sign
(src' = src + (row-95 victim origin - printed origin)) and the wrong-sign rows are withdrawn. The corrected rows are
the evidence of record (the corrected-fx-pins delivery, n=2 byte-identical, rig cs.so md5 52f47f2499d7449cdb98c664cf9444c8).

Setup (run-probe.sh): one ray per probe at row 95 of a duel replay (IN_DUCK from stream row 50, flip at 91), victim at the
out2 row-95 position. Variant a: the ray as captured (victim blend 53, aimed at the head/chest; the unshifted control).
Variant b: the ray shifted by (victim row-95 position - printed position) so it meets the victim where the blend has
swung to 134 (gaityaw -175.18). Variant c: same as b with the attacker pitch bytes differing (angles.x nonzero in the
header). `-n` files: the nudge pair (+-0.2u perpendicular) around the b ray, to show the miss is not a razor edge.
m134: the moving-ducked probe (gaitseq 5 crouchrun): the victim keeps walking into row 95, blend 134, corrected src.

Each file: `# ray:` lines (the ray file used; direction is UNNORMALIZED, frac is of src + 8192 * dir), the victim out2
row-95 line where captured, DUZHBHDR (org, angles, blend, gaityaw, gaitseq), DUZPRB (engine trace: frac, hg, ent). The
corrected delivery also carries DUZHBM9 (the b=0 bone matrix row); DUZPRBX is re-captured in the (c)-variant files only.

Expected (engine, corrected rows of record): s5-l1 a HIT hg=1 frac 0.0686836; s4-l4 a HIT hg=2 frac 0.0689436;
s5-l1 b MISS (world frac 0.1962619; nudges 0.1962623 / 0.1962616); s4-l4 b MISS (world frac 0.0944040; nudges
0.0956725 / 0.0931956); s5-l1 c MISS (0.1962619; nudges 0.1962623 / 0.1962616); s4-l4 c MISS (0.0944040) - the (c)
outcomes are byte-identical to (b), the live-pitch streams land the same row-95 pose; s5-l1 m134 HIT hg=5 frac
0.0686119. The
corrected blend sweep is a single contiguous miss band: HIT at 53/80/100, MISS at 107/120/127/134, HIT at 140/148/160 -
the ducked cell misses only inside about 107..134, and the settled row-150 probe at blend 134 is byte-identical to the
row-95 (b) MISS. Consumed by test/ducked-blend-probe.test.ts.
Source model md5 44718fbdd2dba087a15c2270ba1ea8be (not committed).
