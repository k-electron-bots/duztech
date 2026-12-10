# Ducked-victim blend probe (rig keylines)

Probe rows from the rig (DUZ_PROBE at row 95 = the victim's duck intro frame 4), verbatim from the run logs, r1 of two
byte-identical replicates. Cells s5-l1 and s4-l4 of the Stage 1 capture, victim ducked, glock, urban.mdl.

Setup (run-probe.sh): one ray per probe at row 95 of a duel replay (IN_DUCK from stream row 50, flip at 91), victim at the
out2 row-95 position. Variant a: the ray as captured (victim blend 53, aimed at the head/chest). Variant b: the ray shifted by
(victim row-95 position - printed position) so it meets the victim where the blend has swung to 134 (gaityaw -175.18).
Variant c: same as b with the attacker pitch bytes differing (angles.x nonzero in the header). `-n` files: the nudge pair
(line 0 = +0.2u, line 1 = -0.2u) around the b/c ray, to show the miss is not a razor edge.

Each file: `# ray:` lines (the ray file used; direction is UNNORMALIZED, frac is of src + 8192 * dir), the victim out2 row-95 line,
DUZHBHDR (org, angles, blend, gaityaw), DUZPRB (engine trace: frac, hg, ent), DUZPRBX (the world-only retrace).

Expected (engine): s5-l1 a HIT hg=1 frac 0.0686836; s5-l1 b, c and both nudges MISS the entity (world frac 0.19143);
s4-l4 a HIT hg=2 frac 0.0689436; s4-l4 b and c HIT hg=2 frac 0.0648144. Consumed by test/ducked-blend-probe.test.ts.
Source model md5 44718fbdd2dba087a15c2270ba1ea8be (not committed).
