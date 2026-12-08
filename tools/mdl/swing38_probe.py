"""swing38 ray probe: does any pose variation put a stomach hitbox (group 3) on the +38 knife line?
usage: python3 swing38_probe.py MODEL.mdl   (stdlib only, reuses hitbox.py parser/pose math)
Ray (from melee-hull-swing38 fixture row 300 + reference dll CKnife::SwingAgain): attacker eye = origin + (0,0,17),
pitch +38 (down), yaw 0, length KNIFE_SWING_DISTANCE 48. Victim origin (-1152,-896,-27.9688), yaw 0, feet = origin-36."""
import sys, os, math, struct
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hitbox as H

GN = {1: 'head', 2: 'chest', 3: 'stomach', 4: 'larm', 5: 'rarm', 6: 'lleg', 7: 'rleg', 8: 'shield'}
ATT = (-1192.0, -896.0, -27.9688 + 17.0)
VIC = (-1152.0, -896.0, -27.9688)
PITCH = math.radians(38.0)
D = (math.cos(PITCH), 0.0, -math.sin(PITCH))
L = 48.0
O = (ATT[0] - VIC[0], ATT[1] - VIC[1], ATT[2] - (VIC[2] - 36.0))  # model space, z=0 at feet

def local_pose(d, bones, base, nf, frame):
    out = []
    for i, b in enumerate(bones):
        st = H.streams_for(d, base, i, nf)
        pos = list(b['value'][:3]); ang = list(b['value'][3:])
        for ax in range(6):
            if st[ax] is not None:
                v = H.animval(st[ax], frame)
                if ax < 3: pos[ax] = b['value'][ax] + v * b['scale'][ax]
                else: ang[ax - 3] = b['value'][ax] + v * b['scale'][ax]
        out.append((pos, ang))
    return out

def world(bones, loc):
    mats = []
    for b, (pos, ang) in zip(bones, loc):
        m = H.quat_mat(H.angle_quat(ang[1], ang[0], ang[2]))
        m[0][3], m[1][3], m[2][3] = pos
        if b['parent'] >= 0: m = H.concat(mats[b['parent']], m)
        mats.append(m)
    return mats

def slab(m, h):
    """segment-vs-OBB in bone space. returns (t_entry or None, min distance from segment samples to box)."""
    R = [[m[r][c] for c in range(3)] for r in range(3)]
    t = [m[0][3], m[1][3], m[2][3]]
    def tob(p): return [sum(R[r][c] * (p[r] - t[r]) for r in range(3)) for c in range(3)]
    o = tob(O); dv = tob([O[i] + D[i] for i in range(3)]); dv = [dv[i] - o[i] for i in range(3)]
    t0, t1 = 0.0, L
    for a in range(3):
        lo, hi = h['bbmin'][a], h['bbmax'][a]
        if abs(dv[a]) < 1e-12:
            if o[a] < lo or o[a] > hi: t0 = None; break
        else:
            ta, tb = (lo - o[a]) / dv[a], (hi - o[a]) / dv[a]
            if ta > tb: ta, tb = tb, ta
            t0 = max(t0, ta); t1 = min(t1, tb)
            if t0 > t1: t0 = None; break
    best = 1e9
    n = 960
    for k in range(n + 1):
        s = L * k / n
        p = [o[a] + dv[a] * s for a in range(3)]
        q = [max(h['bbmin'][a] - p[a], 0, p[a] - h['bbmax'][a]) for a in range(3)]
        best = min(best, math.sqrt(sum(x * x for x in q)))
    return t0, best

def evaluate(mats, hbs):
    first = None; hits = []; stom = 1e9
    for i, h in enumerate(hbs):
        te, dist = slab(mats[h['bone']], h)
        if h['group'] == 3: stom = min(stom, dist)
        if te is not None:
            hits.append((te, i, h['group']))
    hits.sort()
    return hits, stom

def main(path):
    d, bones, hbs, seqs = H.load(path)
    numseq, seqindex = struct.unpack_from('<ii', d, 164)
    ai = next(i for i, s in enumerate(seqs) if s['label'] == 'ref_aim_onehanded')
    aim = seqs[ai]
    bs = H.block_size(d, aim['animindex'], len(bones), aim['numframes'])
    gi = next(i for i, s in enumerate(seqs) if s['label'] == 'idle1'); gait = seqs[gi]
    names = [b['name'] for b in bones]
    def aimloc(frame, cell):
        return local_pose(d, bones, aim['animindex'] + cell * bs, aim['numframes'], frame)
    def gaitloc(frame):
        return local_pose(d, bones, gait['animindex'], gait['numframes'], frame)
    def compose(a, g, copy0):
        out = []; copy = copy0
        for i, b in enumerate(bones):
            if names[i] == 'Bip01 Spine': copy = 0
            elif b['parent'] >= 0 and names[b['parent']] == 'Bip01 Pelvis': copy = 1
            out.append(g[i] if copy else a[i])
        return out
    fmt = lambda hits: ', '.join(f"{GN[g]}[hb{i}] t={t:.2f}" for t, i, g in hits) or 'miss'
    # baseline: judge's config
    hits, st = evaluate(world(bones, aimloc(0, 4)), hbs)
    print(f"BASELINE ref_aim_onehanded (seq {ai}) frame 0 cell 4, aim pose only: {fmt(hits)}; min dist to stomach {st:.2f}")
    # A: aim seq only, all frames x cells
    print(f"\nA) aim only, {aim['numframes']} frames x 9 cells:")
    rowsA = []
    for f in range(aim['numframes']):
        for c in range(9):
            hits, st = evaluate(world(bones, aimloc(f, c)), hbs)
            rowsA.append((f, c, hits, st))
            print(f"  f{f} c{c}: first={GN[hits[0][2]] + ' t=%.2f' % hits[0][0] if hits else 'miss'} stomach_hit={'YES' if any(g == 3 for _, _, g in hits) else 'no'} min_stomach_dist={st:.2f}")
    # B: aim + gait idle1 (SDK bone copy rule), all aim frames x cells x gait frames
    for copy0 in (1, 0):
        cnt = {}; stomhit = []; mind = (1e9, None)
        for f in range(aim['numframes']):
            for c in range(9):
                al = aimloc(f, c)
                for gf in range(gait['numframes']):
                    hits, st = evaluate(world(bones, compose(al, gaitloc(gf), copy0)), hbs)
                    key = GN[hits[0][2]] if hits else 'miss'
                    cnt[key] = cnt.get(key, 0) + 1
                    if any(g == 3 for _, _, g in hits): stomhit.append((f, c, gf, hits))
                    if st < mind[0]: mind = (st, (f, c, gf))
        print(f"\nB) aim + gait idle1 ({gait['numframes']} gait frames), copy rule initial={copy0} "
              f"({'Bip01 and Pelvis from gait' if copy0 else 'Bip01 and Pelvis from aim'}): first-hit counts {cnt}")
        print(f"   configs with a stomach box on the path: {len(stomhit)}; closest approach {mind[0]:.2f}u at (aim frame, cell, gait frame)={mind[1]}")
        for f, c, gf, hits in stomhit[:12]:
            print(f"   stomach on path: aim f{f} c{c} gait f{gf}: {fmt(hits)}")

if __name__ == '__main__':
    main(sys.argv[1])
