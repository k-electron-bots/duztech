#!/usr/bin/env python3
"""usage: python3 live_pose.py PATH.mdl [--yaw DEG] [--cell F] [--ts] [--bones]   (stdlib only)

Offline model of the pose the reference engine actually runs for a victim holding a pistol
(seq 19 ref_aim_onehanded, gaitseq 1 idle1). Derived from the live DUZ_BONEDUMP origins (53 bones,
docs/hitbox-live-pose.md); reproduces them to 0.03u rms. Differences from bone_frame0.py --armed:
  * animation values: mstudioanimvalue_t RLE, valid/total byte pair then `valid` int16s;
    sub-animation blocks are numbones*12 bytes apart (NOT hitbox.block_size);
  * upper body = aim sequence blended between sub-animations floor(cell) and +1 (quaternion slerp);
    pelvis children (hips) and everything below Pelvis' leg subtrees come from the gait sequence (frame 0);
  * the whole model is rotated about the vertical by a body-yaw offset (pre-restart capture rows:
    blend0=113 -> -10.40 deg; post-restart blend0=181 -> +37.97 deg), cell 3.888 / 4.431 respectively.
Model space as in hitbox-bones.ts: z=0 at the feet (entity origin z - 36), faces +x before the yaw offset.
"""
import sys, math, struct, os
import hitbox as H

def streams(d, tab, bi, nf):
    o = tab + bi * 12
    offs = struct.unpack_from('<6H', d, o)
    out = []
    for ax in range(6):
        if offs[ax] == 0:
            out.append(None); continue
        p = o + offs[ax]; ch = []; acc = 0
        while acc < nf:
            valid, total = struct.unpack_from('<BB', d, p); p += 2
            vals = struct.unpack_from('<%dh' % valid, d, p); p += 2 * valid
            ch.append((valid, total, list(vals))); acc += total
        out.append(ch)
    return out

def aval(ch, k):
    for valid, total, vals in ch:
        if total > k:
            return vals[k] if valid > k else vals[valid - 1]
        k -= total
    return ch[-1][2][-1]

def local(d, bones, tab, nf, frame):
    out = []
    for i, b in enumerate(bones):
        st = streams(d, tab, i, nf)
        pos = list(b['value'][:3]); ang = list(b['value'][3:])
        for ax in range(6):
            if st[ax] is not None:
                v = aval(st[ax], frame)
                if ax < 3: pos[ax] = b['value'][ax] + v * b['scale'][ax]
                else: ang[ax - 3] = b['value'][ax] + v * b['scale'][ax]
        out.append((pos, ang))
    return out

def a2q(a):
    r, p, y = a[0] * .5, a[1] * .5, a[2] * .5
    sr, cr, sp, cp, sy, cy = math.sin(r), math.cos(r), math.sin(p), math.cos(p), math.sin(y), math.cos(y)
    return (sr*cp*cy - cr*sp*sy, cr*sp*cy + sr*cp*sy, cr*cp*sy - sr*sp*cy, cr*cp*cy + sr*sp*sy)

def slerp(p, q, t):
    if sum((a-b)**2 for a, b in zip(p, q)) > sum((a+b)**2 for a, b in zip(p, q)):
        q = tuple(-x for x in q)
    c = sum(a*b for a, b in zip(p, q))
    if 1 - c > 1e-6:
        om = math.acos(max(-1, min(1, c))); so = math.sin(om)
        s1, s2 = math.sin((1-t)*om)/so, math.sin(t*om)/so
    else:
        s1, s2 = 1 - t, t
    return tuple(s1*a + s2*b for a, b in zip(p, q))

def q2a(q):
    x, y, z, w = q
    m20 = 2*x*z - 2*w*y
    sp = -m20; pitch = math.asin(max(-1, min(1, sp)))
    if abs(sp) < 0.99999:
        roll = math.atan2(2*y*z + 2*w*x, 1 - 2*x*x - 2*y*y); yaw = math.atan2(2*x*y + 2*w*z, 1 - 2*y*y - 2*z*z)
    else:
        roll = math.atan2(-(2*y*z - 2*w*x), 1 - 2*x*x - 2*z*z); yaw = 0.0
    return [roll, pitch, yaw]

def blend(a, b, w):
    return [([p1[k]*(1-w) + p2[k]*w for k in range(3)], q2a(slerp(a2q(a1), a2q(a2), w)))
            for (p1, a1), (p2, a2) in zip(a, b)]

def pose_mats(path, cell=3.88833, yaw=-10.4):
    d, bones, hbs, seqs = H.load(path)
    aim = next(s for s in seqs if s['label'] == 'ref_aim_onehanded')
    gait = next(s for s in seqs if s['label'] == 'idle1')
    nb = len(bones)
    c = int(cell); w = cell - c
    al = blend(local(d, bones, aim['animindex'] + c*nb*12, aim['numframes'], 0),
               local(d, bones, aim['animindex'] + (c+1)*nb*12, aim['numframes'], 0), w)
    gl = local(d, bones, gait['animindex'], gait['numframes'], 0)
    loc = []; copy = 1
    for i, b in enumerate(bones):
        if b['name'] == 'Bip01 Spine': copy = 0
        elif b['parent'] >= 0 and bones[b['parent']]['name'] == 'Bip01 Pelvis': copy = 1
        loc.append(gl[i] if copy else al[i])
    mats = []
    for b, (pos, ang) in zip(bones, loc):
        m = H.quat_mat(H.angle_quat(ang[1], ang[0], ang[2]))
        m[0][3], m[1][3], m[2][3] = pos
        if b['parent'] >= 0: m = H.concat(mats[b['parent']], m)
        mats.append(m)
    cy, sy = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    cp, sp = math.cos(math.radians(model_pitch)), math.sin(math.radians(model_pitch))
    Ry = [[cp, 0, sp, 0], [0, 1, 0, 0], [-sp, 0, cp, 0]]
    Rz = [[cy, -sy, 0, 0], [sy, cy, 0, 0], [0, 0, 1, 0]]
    mats = [H.concat(Rz, H.concat(Ry, m)) for m in mats]
    for m in mats: m[2][3] += 36.0
    return d, bones, hbs, mats

GROUP = {1: 'head', 2: 'chest', 3: 'stomach', 4: 'arms', 5: 'arms', 6: 'legs', 7: 'legs'}

def ts_block(path, **kw):
    d, bones, hbs, mats = pose_mats(path, **kw)
    lines = ['  onehanded: [']
    for h in hbs:
        if h['group'] == 8: continue
        m = mats[h['bone']]
        r = ', '.join('%.6f' % m[i][j] for i in range(3) for j in range(3))
        lines.append("    { group: '%s', bone: %d," % (GROUP[h['group']], h['bone']))
        lines.append('      r: [%s],' % r)
        lines.append('      t: [%.6f, %.6f, %.6f],' % (m[0][3], m[1][3], m[2][3]))
        lines.append('      min: [%s], max: [%s] },' % (', '.join('%.4f' % v for v in h['bbmin']), ', '.join('%.4f' % v for v in h['bbmax'])))
    lines.append('  ],')
    return '\n'.join(lines)


# ---- continuous pose function (judge: gaitYaw port + 3x3 aim grid), source: reference dll player.cpp
# CalculateYawBlend / CalculatePitchBlend.  blend0 = 255 - clamp((aimYaw - gaitYaw)/90*128 + 127);
# blend1 = clamp((45 - int(pitch*3)) * 255/90).  Aim seq sub-anim = 3*row + col, col = 2*b0/255, row = 2*b1/255 (row direction
# for pitch is the part still to verify with a pitched dump; level aim b1=127 -> row ~1 is verified).
def blends(aim_yaw, gait_yaw, pitch):
    fy = math.fmod(aim_yaw - gait_yaw, 360.0)
    if fy < -180: fy += 360
    elif fy > 180: fy -= 360
    fy = max(0.0, min(255.0, fy / 90.0 * 128 + 127))
    b0 = int(255.0 - fy)
    rng = float(int(pitch * 3.0))
    if rng <= -45: b1 = 255
    elif rng >= 45: b1 = 0
    else: b1 = int((45.0 - rng) * (255.0 / 90.0))
    return b0, b1

def grid_locals(path, seqname='ref_aim_onehanded', pev_frame=0.0, interp=True, gaitname='idle1'):
    """pev_frame = pev->frame (0..255). Multi-frame aim sequences (knife, dualpistols: 31 frames) are sampled at
    f = pev_frame*(numframes-1)/256 (StudioSetupBones), lerp/slerp between floor and floor+1 when interp."""
    d, bones, hbs, seqs = H.load(path)
    aim = next(s for s in seqs if s['label'] == seqname)
    gait = next(s for s in seqs if s['label'] == gaitname)
    nb = len(bones)
    nf = aim['numframes']
    f = pev_frame * (nf - 1) / 256.0
    f0 = int(f); w = f - f0
    def cell(c, fr): return local(d, bones, aim['animindex'] + c*nb*12, nf, fr)
    cells = [cell(c, f0) for c in range(9)]
    if interp and w > 1e-9 and f0 + 1 < nf:
        c1 = [cell(c, f0 + 1) for c in range(9)]
        cells = [blend(a, b, w) for a, b in zip(cells, c1)]
    gl = local(d, bones, gait['animindex'], gait['numframes'], 0)
    return d, bones, hbs, cells, gl

def pose_grid(path, b0, b1, gait_yaw, model_pitch=0.0, seqname='ref_aim_onehanded', row_flip=False, pev_frame=0.0, interp=True, cache={}):
    """model_pitch = pev->angles.x (= -v_angle.x/3 for players); rotates the model about the entity origin
    about the y axis (verified: pitched dumps v_angle -30/+30 fit at 0.009/0.032u rms with row=2*b1/255, no row flip)."""
    key = (path, seqname, round(pev_frame, 3), interp)
    if key not in cache: cache[key] = grid_locals(path, seqname, pev_frame, interp)
    d, bones, hbs, cells, gl = cache[key]
    col = 2.0 * b0 / 255.0
    row = 2.0 * (255 - b1 if row_flip else b1) / 255.0
    c0 = min(int(col), 1); wc = col - c0
    r0 = min(int(row), 1); wr = row - r0
    top = blend(cells[3*r0 + c0], cells[3*r0 + c0 + 1], wc)
    bot = blend(cells[3*(r0+1) + c0], cells[3*(r0+1) + c0 + 1], wc) if wr > 1e-9 else top
    al = blend(top, bot, wr) if wr > 1e-9 else top
    loc = []; copy = 1
    for i, b in enumerate(bones):
        if b['name'] == 'Bip01 Spine': copy = 0
        elif b['parent'] >= 0 and bones[b['parent']]['name'] == 'Bip01 Pelvis': copy = 1
        loc.append(gl[i] if copy else al[i])
    mats = []
    for b, (pos, ang) in zip(bones, loc):
        m = H.quat_mat(H.angle_quat(ang[1], ang[0], ang[2]))
        m[0][3], m[1][3], m[2][3] = pos
        if b['parent'] >= 0: m = H.concat(mats[b['parent']], m)
        mats.append(m)
    cy, sy = math.cos(math.radians(gait_yaw)), math.sin(math.radians(gait_yaw))
    cp, sp = math.cos(math.radians(model_pitch)), math.sin(math.radians(model_pitch))
    Ry = [[cp, 0, sp, 0], [0, 1, 0, 0], [-sp, 0, cp, 0]]
    Rz = [[cy, -sy, 0, 0], [sy, cy, 0, 0], [0, 0, 1, 0]]
    mats = [H.concat(Rz, H.concat(Ry, m)) for m in mats]
    for m in mats: m[2][3] += 36.0
    return d, bones, hbs, mats

def grid_ts(path, seqname='ref_aim_onehanded', const='ONEHANDED_GRID', gaitname='idle1'):
    """Baked inputs for the runtime pose function (sim port): per bone parent, the 9 aim-grid sub-anim locals
    [x,y,z,roll,pitch,yaw] (HL angle order ang[0..2], radians; quat = H.angle_quat(ang[1],ang[0],ang[2])), the
    gait idle1 frame-0 locals, and the hitbox table. Runtime: slerp cells (col=2*b0/255,row=2*b1/255), spine
    subtree from aim, pelvis-child subtrees (hips) and Pelvis itself from gait, FK, then Ry(pev->angles.x), Rz(gaitYaw), z+36."""
    d, bones, hbs, cells, gl = grid_locals(path, seqname, gaitname=gaitname)
    f = lambda pa: '[' + ', '.join('%.6f' % v for v in (list(pa[0]) + list(pa[1]))) + ']'
    out = ['// GENERATED (do not hand-edit): python3 tools/mdl/live_pose.py %s --grid-ts --seq %s --const %s' % (os.path.basename(path), seqname, const),
           '// Model: %s (reference game model; regenerate against the rig copy).' % os.path.basename(path),
           'export const %s = {' % const, '  parent: [%s],' % ', '.join(str(b['parent']) for b in bones),
           '  names: [%s],' % ', '.join("'%s'" % b['name'] for b in bones), '  cells: [']
    for c in cells: out.append('    [' + ', '.join(f(x) for x in c) + '],')
    out.append('  ],'); out.append('  gait: [' + ', '.join(f(x) for x in gl) + '],')
    out.append('  // gait sequences (pev->gaitsequence), FRAME 0 ONLY: the engine ignores the gait frame for bone/hitbox placement (walk dumps: frame 0 fits 0.07-0.1u rms; gaitframe/pev->frame fit 3-11u)')
    out.append('  gaits: {')
    _d, _b, _h, _seqs = H.load(path)
    nb = len(bones)
    for gi in range(1, 10):
        sd = _seqs[gi]
        gl_i = local(d, bones, sd['animindex'], sd['numframes'], 0)
        out.append('    %d: { label: \'%s\', locals: [%s] },' % (gi, sd['label'], ', '.join(f(x) for x in gl_i)))
    out.append('  },')
    out.append('  hitboxes: [' + ', '.join("{ group: %d, bone: %d, min: [%s], max: [%s] }" % (h['group'], h['bone'], ', '.join('%.4f' % v for v in h['bbmin']), ', '.join('%.4f' % v for v in h['bbmax'])) for h in hbs if h['group'] != 8) + '],')
    aim = next(x for x in _seqs if x['label'] == seqname); nf = aim['numframes']
    if nf > 2:
        import base64, struct
        V = [[[v for pa in local(d, bones, aim['animindex'] + c*nb*12, nf, fr) for v in (list(pa[0]) + list(pa[1]))] for fr in range(nf)] for c in range(9)]
        idx = []; dat = []
        for c in range(9):
            for ch in range(nb*6):
                ser = [V[c][fr][ch] for fr in range(nf)]
                if max(ser) - min(ser) > 5e-4: idx.append(c*nb*6 + ch); dat += ser
        out.append('  // ANIMATED aim sequence: pev->frame advances (CBaseAnimating::StudioFrameAdvance); sample f = pev->frame*(frames-1)/256, lerp/slerp floor..floor+1.')
        out.append('  // animIdx[k] = cell*numBones*6 + bone*6 + channel(0..5 = x,y,z, ang0..2) of `cells` replaced per frame by animData[k*frames + frame] (float32 LE, base64).')
        out.append('  frames: %d,' % nf)
        out.append('  animIdx: [%s],' % ', '.join(map(str, idx)))
        out.append("  animData: '%s'," % base64.b64encode(struct.pack('<%df' % len(dat), *dat)).decode())
    out.append('} as const'); return '\n'.join(out)

def crouch_cells_ts(path, seqs, gaitname='crouch_idle'):
    """Crouch aim cells only (ducked victims): per class the 9 aim-grid cells of its crouch_aim_* sequence. Bones, hitboxes and the
    gaits table are the standing grids' (same model); the gait source is a parameter (the engine plays crouch_idle, gaitsequence 2, for a
    settled-ducked player; the old exporter hardcoded idle1). `seqs` maps class -> sequence label."""
    f = lambda pa: '[' + ', '.join('%.6f' % v for v in (list(pa[0]) + list(pa[1]))) + ']'
    out = []
    for cls, seqname in seqs:
        d, bones, hbs, cells, gl = grid_locals(path, seqname, gaitname=gaitname)
        out.append('  // %s: %s frame 0, 9 aim cells (gait source %s).' % (cls, seqname, gaitname))
        out.append('  %s: [' % cls)
        for c in cells: out.append('    [' + ', '.join(f(x) for x in c) + '],')
        out.append('  ],')
    return out

if __name__ == '__main__':
    a = sys.argv
    kw = {}
    if '--yaw' in a: kw['yaw'] = float(a[a.index('--yaw') + 1])
    if '--cell' in a: kw['cell'] = float(a[a.index('--cell') + 1])
    if '--ts' in a:
        print(ts_block(a[1], **kw))
    if '--grid-ts' in a:
        print(grid_ts(a[1], a[a.index('--seq')+1], a[a.index('--const')+1]) if '--seq' in a else grid_ts(a[1]))
    if '--crouch-cells' in a:
        gn = a[a.index('--gait') + 1] if '--gait' in a else 'crouch_idle'
        print('// GENERATED by tools/mdl/live_pose.py %s --crouch-cells --gait %s (retail urban.mdl, md5 44718fbdd2dba087a15c2270ba1ea8be). Do not hand-edit.' % (os.path.basename(a[1]), gn))
        print('// Derived numbers only: no .mdl and no Valve asset is committed (ADR-0003). Crouch aim cells for ducked victims,')
        print('// seq 16 crouch_aim_onehanded, 30 crouch_aim_rifle, 73 crouch_aim_knife, frame 0. Bones, hitboxes and gaits are the standing grids\'.')
        print('export const CROUCH_CELLS = {')
        print('\n'.join(crouch_cells_ts(a[1], [('onehanded', 'crouch_aim_onehanded'), ('rifle', 'crouch_aim_rifle'), ('knife', 'crouch_aim_knife')], gn)))
        print('} as const')
    if '--bones' in a:
        d, bones, hbs, mats = pose_mats(a[1], **kw)
        for i, m in enumerate(mats):
            print(i, bones[i]['name'], '%.4f %.4f %.4f' % (m[0][3], m[1][3], m[2][3]))
