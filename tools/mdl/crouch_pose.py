#!/usr/bin/env python3
"""Generate src/hitbox-bones-crouch.ts and src/hitbox-bones-standing.ts from the hitbox-dump fixtures (urban.mdl victim).

Usage:
  python3 tools/mdl/crouch_pose.py hb-a1.events-raw.txt hb-a3.events-raw.txt \
    --hbt hbt/stpbt-r1.events.txt hbt/stpbt-r2.events.txt hbt/cvhbt-s1-r1.events.txt hbt/cvhbt-s1-r2.events.txt \
    > packages/sim/src/hitbox-bones-crouch.ts
  (paths relative to packages/sim/test/fixtures/oracle/duel/hitbox-dump/; add --standing-only for the standing file;
  pipe through biome format to match the committed formatting)

Provenance (re-sourced 2026-12-08, judge ruling 2026-12-07: DUZHBT == DUZHBM accepted for aim-idle seqs 16/19):
the STANDING, SETTLED and HIT tables derive from the DUZHBT trace-pose bones (SV_StudioPlayerTracePose inputs,
r_studio.cpp:761-779) in the hbt/ fixtures (PR #891, rig cs.so b73b28b7f428bdbf0e1f7147843076de): stpbt row 10
(standing, seq 19) and cvhbt row 170 (settled ducked, seq 16). The script re-verifies DUZHBT == DUZHBM
byte-for-byte on all 53 bones against both the same file's DUZHBM lines and the general dump (hb-a1 rows 10 and
150/100, PRs #871/#879, rig cs.so 9b4e58f780bc38c60620dda47c3297b1), so the generated numbers cannot move. The
INTRO rows 91-95 keep the DUZHBM source (hb-a3): no trace-pose capture exists for the intro frames.

Frames: rows 91-95 are the crouch intro (seq 16 frames 0, 76.7578, 153.5156, 230.3906, 51.1484), row 150 the settled pose
(== row 100 == cvhbt row 170, verified here). Conversion to the sim's body frame (origin at the FEET, model faces +x):
R_body = M * R_world and t_body = M * (t_world - org_row) + (0,0,H) with M = diag(-1,-1,1) (victim yaw 180) and H the row's hull
half height: 36 while FL_DUCKING is clear (standing rows), 18 once it is set (the origin is the hull centre; it steps -18 at the
duck flip with the feet planted, so the feet = org - H in every row).
The +36 on standing rows is the MEASURED constant offset of the dump's translation frame: exactly 36.000 on every standing bone
against the sim's verified standing onehanded table. The ducked rows take +18: the settled head bone then lands 14.88 below the
standing head bone in the world, matching the dump's measured net drop.
Cross-check: the converted settled head bone sits 13.8 below the converted standing head bone (the dump's net world drop is 14.88;
the difference is the pose delta between the two captures' aim blends). No fitted scale anywhere: def values are copied verbatim.
Engine hit groups: 1 head, 2 chest, 3 stomach, 4/5 arms, 6/7 legs; group 8 (shield) is dropped, matching the sim's tables.
"""
import re, sys

GROUP = {1: 'head', 2: 'chest', 3: 'stomach', 4: 'arms', 5: 'arms', 6: 'legs', 7: 'legs'}
# The engine expands every trace hitbox by sv_clienttrace at trace time (svct=1.0000 on every dump header). Judge ruling
# 2026-12-07: expansion applied AT TRACE TIME, never baked into the tables; shape is an OPEN placeholder (uniform inflate,
# SV_CLIENTTRACE in damage.ts) until path 2's live-hit-tick capture decides swept hull vs inflate. Tables stay RAW.
EXPAND = 0.0

def parse(paths, tag='DUZHBM'):
    raw = '\n'.join(open(p).read() for p in paths)
    hdrs, defs, mats = {}, {}, {}
    for l in raw.split('\n'):
        m = re.match(r'DUZHBHDR row=(\d+) .* flags=(\d+) .* org=([-\d.,]+) ang=([-\d.,]+)', l)
        if m: hdrs[int(m.group(1))] = (m.group(3), m.group(4), m.group(2))
        m = re.match(r'DUZHBDEF row=(\d+) h=(\d+) bone=(\d+) group=(\d+) bbmin=([-\d.,]+) bbmax=([-\d.,]+)', l)
        if m:
            row = int(m.group(1))
            defs.setdefault(row, {})[int(m.group(2))] = (int(m.group(3)), int(m.group(4)), m.group(5), m.group(6))
        m = re.match(rf'{tag} row=(\d+) b=(\d+) m=([-\d.,]+)', l)
        if m:
            mats.setdefault(int(m.group(1)), {})[int(m.group(2))] = [float(x) for x in m.group(3).split(',')]
    return hdrs, defs, mats

def table(hdrs, defs, mats, row):
    org = [float(x) for x in hdrs[row][0].split(',')]
    ang = [float(x) for x in hdrs[row][1].split(',')]
    flags = int(hdrs[row][2])
    half = 18 if flags & 16384 else 36  # FL_DUCKING: the origin is the hull centre, feet planted at org - half
    assert abs(ang[1] - 180) < 1e-3, f'row {row} yaw {ang[1]}'
    out = []
    for h in sorted(defs[row]):
        bone, grp, mn, mx = defs[row][h]
        # Judge ruling 2026-12-07: the unshielded skip is hitbox index 20 ONLY (the engine's trace takes a
        # skip-shield flag; no bone-level or arm-chain skip). h=15 (bone 12, group 4) stays in.
        if grp == 8: continue
        m = mats[row][bone]
        # M = diag(-1,-1,1): negate rows 0 and 1 of R_world; t_body = M*(t_world - org) + (0,0,half)
        r = [-m[0], -m[1], -m[2], -m[4], -m[5], -m[6], m[8], m[9], m[10]]
        t = [-(m[3] - org[0]), -(m[7] - org[1]), (m[11] - org[2]) + half]
        if EXPAND:
            mn = ','.join(f'{float(v)-EXPAND:.4f}' for v in mn.split(','))
            mx = ','.join(f'{float(v)+EXPAND:.4f}' for v in mx.split(','))
        out.append((GROUP[grp], bone, r, t, mn, mx))
    return out

def box(tb):
    for grp, bone, r, t, mn, mx in tb:
        rs = ','.join(f'{v:.6f}' for v in r)
        ts = ','.join(f'{v:.6f}' for v in t)
        print(f"    {{ group: '{grp}', bone: {bone},")
        print(f'      r: [{rs}],')
        print(f'      t: [{ts}],')
        print(f'      min: [{mn}], max: [{mx}] }},')

def emit(decl, tables, flat=False):
    print(decl)
    if flat:
        box(tables)
    else:
        for tb in tables:
            print('  [')
            box(tb)
            print('  ],')
    print(']')
    print()

CLASS_META = {
    # (const name, ducked sequence, intro frames per the fixture README)
    'rifle': ('CROUCH_RIFLE', 'seq 30 crouch_aim_rifle', '0/76.7578/153.5156/230.3906/51.1484'),
    'knife': ('CROUCH_KNIFE', 'seq 73 crouch_aim_knife', '0/30.7031/61.4062/92.1562/122.8594'),
}

def main_class(cls, paths):
    """Emit hitbox-bones-crouch-<cls>.ts from the #914 class dumps (hbr-*/hbk-*).

    paths: <a1.events-raw> <a3-r1.events-raw> <a3-r2.events-raw>. Source of record: the DUZHBT trace-pose
    lines (the #914 boots emit all variants together). Only the commissioned rows are consumed: intro 91-95
    (a3) and settled 150 (a1); the knife standing-held rows jitter between boots (frame-counter animation,
    fixture README disclosure) and are never read here.
    """
    name, seq_label, intro_frames = CLASS_META[cls]
    h1, d1, m1 = parse([paths[0]], tag='DUZHBT')
    h3, d3, m3 = parse(paths[1:3], tag='DUZHBT')
    # Replicates: the intro runs are byte-identical between r1/r2 on the commissioned rows (README). parse()
    # overwrote duplicates with identical values; verify by re-parsing r2 alone and comparing.
    h3b, d3b, m3b = parse([paths[2]], tag='DUZHBT')
    for row in (91, 92, 93, 94, 95):
        assert m3[row] == m3b[row], f'{cls} intro replicate mismatch row {row}'
        assert d3[row] == d3b[row], f'{cls} intro defs replicate mismatch row {row}'
    # Settled rows identical; defs static across files and rows.
    for b in m1[150]: assert m1[150][b] == m1[100][b], f'{cls} settled rows differ on bone {b}'
    for row in (91, 92, 93, 94, 95): assert d3[row] == d1[150], f'{cls} defs differ at intro row {row}'
    # Within-file variants agree on the consumed rows (DUZHBT == DUZHBM).
    for tag_paths, rows, mref in ((paths[:1], (150, 100), m1), (paths[1:2], (91, 92, 93, 94, 95), m3)):
        _, _, mm_ = parse(tag_paths, tag='DUZHBM')
        for row in rows: assert mm_[row] == mref[row], f'{cls} DUZHBT != DUZHBM row {row}'
    hdrs = {**h1, **h3}; defs = {**d1, **d3}; mats = {**m1, **m3}
    for row in (91, 92, 93, 94, 95, 150):
        assert int(hdrs[row][2]) & 16384, f'{cls} row {row} not ducked'
    stem = 'hbr' if cls == 'rifle' else 'hbk'
    print(f'// GENERATED by tools/mdl/crouch_pose.py --crouch-class {cls} from the #914 class dumps (usage in the script).')
    print(f'// Sources of record: the DUZHBT trace-pose lines of packages/sim/test/fixtures/oracle/duel/hitbox-dump/')
    print(f'// {stem}-a1 (settled row 150 == 100) and {stem}-a3-r1 (intro rows 91-95; r2 replicate verified byte-identical),')
    print(f'// rig cs.so eda30cec7d004d1b706294f4db4229aa; urban victim, the duel ent-2 model. {seq_label}: INTRO = the')
    print(f'// 5 dumped intro rows 91-95 (frames {intro_frames}, one per 10 ms row from the duck flip),')
    print(f'// SETTLED = row 150. Conversion and the +18 settled-ducked frame offset: see the script.')
    print(f'// Do not hand-edit; regenerate.')
    print("import type { BoneBox } from './hitbox-bones'")
    print()
    emit(f'export const {name}_INTRO: readonly (readonly BoneBox[])[] = [', [table(hdrs, defs, mats, r) for r in (91, 92, 93, 94, 95)])
    emit(f'export const {name}_SETTLED: readonly BoneBox[] = [', table(hdrs, defs, mats, 150), flat=True)

def main():
    if '--crouch-class' in sys.argv:
        i = sys.argv.index('--crouch-class')
        cls = sys.argv[i + 1]
        paths = [a for j, a in enumerate(sys.argv[1:]) if not a.startswith('--') and j != i]
        if cls not in CLASS_META or len(paths) != 3:
            sys.exit('usage: crouch_pose.py --crouch-class rifle|knife <a1.events-raw> <a3-r1.events-raw> <a3-r2.events-raw>')
        main_class(cls, paths)
        return
    paths = [a for a in sys.argv[1:] if not a.startswith('--')]
    hbt = None
    if '--hbt' in sys.argv:
        i = sys.argv.index('--hbt')
        hbt = [a for a in sys.argv[i + 1:] if not a.startswith('--')]
        paths = [p for p in paths if p not in hbt]
    if not hbt or len(hbt) != 4:
        sys.exit('usage: crouch_pose.py <duzhbm dumps...> --hbt <stpbt-r1> <stpbt-r2> <cvhbt-r1> <cvhbt-r2> '
                 '[--standing-only|--standing] [--check]')
    hdrs, defs, mats = parse(paths)

    # Trace-pose re-source (judge 2026-12-07). hbt order: stpbt r1/r2 (standing row 10), cvhbt r1/r2 (ducked row 170).
    th = [parse([p], tag='DUZHBT') for p in hbt]
    tm = [parse([p], tag='DUZHBM') for p in hbt]
    st_row, cv_row = 10, 170
    # Replicates agree (n=2 each).
    for pair, row in (((0, 1), st_row), ((2, 3), cv_row)):
        a, b = pair
        assert th[a][1][row] == th[b][1][row], f'hbt replicate defs differ, row {row}'
        assert th[a][2][row] == th[b][2][row], f'hbt replicate bones differ, row {row}'
        assert th[a][0][row] == th[b][0][row], f'hbt replicate header differs, row {row}'
    # Within each hbt file the trace-pose bones equal the live-pose bones (DUZHBT == DUZHBM).
    for k, row in ((0, st_row), (2, cv_row)):
        assert th[k][2][row] == tm[k][2][row], f'DUZHBT != DUZHBM within {hbt[k]} row {row}'
    # And against the general dump: standing row 10, ducked cvhbt row 170 == hb-a1 rows 150 and 100.
    assert th[0][2][st_row] == mats[10], 'DUZHBT standing row 10 != hb-a1 DUZHBM row 10'
    assert th[2][2][cv_row] == mats[150], 'DUZHBT cvhbt row 170 != hb-a1 DUZHBM row 150'
    assert th[2][2][cv_row] == mats[100], 'DUZHBT cvhbt row 170 != hb-a1 DUZHBM row 100'
    assert th[0][1][st_row] == defs[10] and th[2][1][cv_row] == defs[150], 'hbt defs differ from the general dump'
    # Poses as expected: standing flags clear of FL_DUCKING, ducked settled (25096 per the fixture README).
    assert not int(th[0][0][st_row][2]) & 16384, f'stpbt row {st_row} unexpectedly ducked'
    assert th[2][0][cv_row][2] == '25096', f'cvhbt row {cv_row} flags {th[2][0][cv_row][2]}'
    # Swap the source of record: rows 10 and 150 now derive from the DUZHBT files (identical by the asserts above).
    mats[10], defs[10], hdrs[10] = th[0][2][st_row], th[0][1][st_row], th[0][0][st_row]
    mats[150], defs[150], hdrs[150] = th[2][2][cv_row], th[2][1][cv_row], th[2][0][cv_row]

    # defs static across rows; settled rows identical
    base = defs[10]
    for row in defs: assert defs[row] == base, f'defs differ at row {row}'
    # Standing rows 10/50/90 hold the same pose (the README: held UNCHANGED from the press through +400 ms);
    # verify before emitting one standing table from row 10.
    for row in (50, 90):
        for b in mats[10]: assert mats[10][b] == mats[row][b], f'standing rows differ on bone {b}'
    if '--check' in sys.argv:
        for row in (10, 50, 90):
            for grp, bone, r, t, mn, mx in table(hdrs, defs, mats, row):
                pass
        print('check ok', file=sys.stderr)
        return
    standing_only = '--standing-only' in sys.argv
    print('// GENERATED by tools/mdl/crouch_pose.py --hbt (usage in the script). Sources of record: the DUZHBT')
    print('// trace-pose bones in packages/sim/test/fixtures/oracle/duel/hitbox-dump/hbt/ (PR #891, rig cs.so')
    print('// b73b28b7f428bdbf0e1f7147843076de; judge 2026-12-07: DUZHBT == DUZHBM for aim-idle seqs 16/19, re-verified')
    print('// byte-identical on all 53 bones against the hb-a1 DUZHBM dump, PRs #871/#879, rig cs.so')
    print('// 9b4e58f780bc38c60620dda47c3297b1, at every regeneration; urban victim, the duel ent-2 model).')
    if not standing_only:
        print('// seq 16 crouch_aim_onehanded: INTRO = the 5 dumped intro rows 91-95 (frames 0/76.7578/153.5156/230.3906/51.1484, one per')
        print('// 10 ms row from the duck flip) keep the DUZHBM source (hb-a3; no trace-pose capture of the intro frames).')
        print('// SETTLED = hb-a1 row 150 (== row 100 == cvhbt row 170). Conversion and the measured +36 frame offset: see the script.')
    print('// Do not hand-edit; regenerate.')
    print("import type { BoneBox } from './hitbox-bones'")
    print()
    if not standing_only:
        emit('export const CROUCH_ONEHANDED_INTRO: readonly (readonly BoneBox[])[] = [', [table(hdrs, defs, mats, r) for r in (91, 92, 93, 94, 95)])
        emit('export const CROUCH_ONEHANDED_SETTLED: readonly BoneBox[] = [', table(hdrs, defs, mats, 150), flat=True)
    if '--standing' in sys.argv or standing_only:
        print('// STANDING_ONEHANDED: the dumped standing idle pose (seq 19 ref_aim_onehanded, blend 53,127, gaitseq 1,')
        print('// gaityaw 127.4436, pitch 0), stpbt row 10; the general-dump rows 10/50/90 verified byte-identical.')
        print('// Consumed by the trace path (damage.ts, standing onehanded victims).')
        emit('export const STANDING_ONEHANDED: readonly BoneBox[] = [', table(hdrs, defs, mats, 10), flat=True)
    if not standing_only:
        print('// CROUCH_ONEHANDED_HIT: the live-hit-tick pose, sourced from the cvhbt-s1 trace-pose dump (PR #891): victim row 170')
        print('// (t=201.7100, the tick DUZFB fired in cv-awp-s1), seq 16 frame 179.1484, blend 53,127, gaitseq 2. Trace-pose twin of')
        print('// the cvhb-s1 capture (PR #879, judge spec b); byte-identical to its DUZHBM lines, re-verified at regeneration. The')
        print('// settled aim-blend frame jitters +/-0.05 between captures; this snapshot is the exact pose the live hg1 trace resolved.')
        emit('export const CROUCH_ONEHANDED_HIT: readonly BoneBox[] = [', table(hdrs, defs, mats, 150), flat=True)

main()
