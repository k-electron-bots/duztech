#!/usr/bin/env python3
"""Generate src/hitbox-bones-crouch.ts from the hitbox-dump fixtures (PR #871, duel/hitbox-dump/hb-a1, urban.mdl victim).

Usage: python3 tools/mdl/crouch_pose.py packages/sim/test/fixtures/oracle/duel/hitbox-dump/hb-a1.events-raw.txt > packages/sim/src/hitbox-bones-crouch.ts

Frames: rows 91-95 are the crouch intro (seq 16 frames 0, 76.7578, 153.5156, 230.3906, 51.1484), row 150 the settled pose
(== row 100, verified here). Conversion to the sim's body frame (origin at the FEET, model faces +x):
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

def parse(paths):
    raw = '\n'.join(open(p).read() for p in paths)
    hdrs, defs, mats = {}, {}, {}
    for l in raw.split('\n'):
        m = re.match(r'DUZHBHDR row=(\d+) .* flags=(\d+) .* org=([-\d.,]+) ang=([-\d.,]+)', l)
        if m: hdrs[int(m.group(1))] = (m.group(3), m.group(4), m.group(2))
        m = re.match(r'DUZHBDEF row=(\d+) h=(\d+) bone=(\d+) group=(\d+) bbmin=([-\d.,]+) bbmax=([-\d.,]+)', l)
        if m:
            row = int(m.group(1))
            defs.setdefault(row, {})[int(m.group(2))] = (int(m.group(3)), int(m.group(4)), m.group(5), m.group(6))
        m = re.match(r'DUZHBM row=(\d+) b=(\d+) m=([-\d.,]+)', l)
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

def main():
    paths = [a for a in sys.argv[1:] if not a.startswith('--')]
    cvhb = None
    if '--cvhb' in sys.argv:
        i = sys.argv.index('--cvhb')
        cvhb = sys.argv[i + 1]
        paths = [p for p in paths if p != cvhb]
    hdrs, defs, mats = parse(paths)
    # defs static across rows; settled rows identical
    base = defs[10]
    for row in defs: assert defs[row] == base, f'defs differ at row {row}'
    for b in mats[150]: assert mats[150][b] == mats[100][b], f'settled rows differ on bone {b}'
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
    print('// GENERATED by tools/mdl/crouch_pose.py from packages/sim/test/fixtures/oracle/duel/hitbox-dump/hb-a1.events-raw.txt')
    print('// (hitbox-dump cell, PRs #871/#879 (DUZHBHDR v2), rig cs.so 9b4e58f780bc38c60620dda47c3297b1; urban victim, the duel')
    print('// ent-2 model). Do not hand-edit; regenerate.')
    if not standing_only:
        print('// seq 16 crouch_aim_onehanded: INTRO = the 5 dumped intro rows 91-95 (frames 0/76.7578/153.5156/230.3906/51.1484, one per')
        print('// 10 ms row from the duck flip), SETTLED = row 150 (== row 100). Conversion and the measured +36 frame offset: see the script.')
    print("import type { BoneBox } from './hitbox-bones'")
    print()
    if not standing_only:
        emit('export const CROUCH_ONEHANDED_INTRO: readonly (readonly BoneBox[])[] = [', [table(hdrs, defs, mats, r) for r in (91, 92, 93, 94, 95)])
        emit('export const CROUCH_ONEHANDED_SETTLED: readonly BoneBox[] = [', table(hdrs, defs, mats, 150), flat=True)
    if '--standing' in sys.argv or standing_only:
        print('// STANDING_ONEHANDED: the dumped standing idle pose (seq 19 ref_aim_onehanded, blend 53,127, gaitseq 1,')
        print('// gaityaw 127.4436, pitch 0), rows 10/50/90 verified byte-identical. Trace-valid per the judge 2026-12-07')
        print('// (DUZHBT == DUZHBM accepted for aim-idle seqs 16/19). PROVISIONAL: not yet consumed by the trace path;')
        print('// the standing-table replacement PR wires it with a before/after re-run of every hit-asserting cell.')
        emit('export const STANDING_ONEHANDED: readonly BoneBox[] = [', table(hdrs, defs, mats, 10), flat=True)
    if cvhb and not standing_only:
        h2, d2, m2 = parse([cvhb])
        for row in (170,):
            assert h2[row][2] == '25096', f'cvhb row {row} flags {h2[row][2]}'
        assert defs[150] == d2[170], 'cvhb defs differ from the general dump'
        print('// CROUCH_ONEHANDED_HIT: the live-hit-tick pose from the cvhb-s1 capture (PR #879, judge spec b): victim row 170')
        print('// (t=201.7100, the tick DUZFB fired in cv-awp-s1), seq 16 frame 179.1484, blend 53,127, gaitseq 2. The settled aim-blend')
        print('// frame jitters +/-0.05 between captures; this snapshot is the exact pose the live hg1 trace resolved.')
        emit('export const CROUCH_ONEHANDED_HIT: readonly BoneBox[] = [', table(h2, d2, m2, 170), flat=True)

main()
