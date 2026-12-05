#!/usr/bin/env python3
"""E33 probe-pair selection (row 1.65). GEOMETRY ONLY: no lightmap or light-value data is read.
Inputs: packages/sim/src/maps/arena-boxes.json, arena-entities.json. Sun azimuth: west
(light travels +x), from the light_environment entity. Deterministic: candidates are ordered
by sha256 of their coordinates, never by anything measured from renders.
Run: python3 tools/e33/select_pairs.py  (prints JSON)"""
import json, hashlib, sys, os
R = os.path.join(os.path.dirname(__file__), '..', '..', 'packages', 'sim', 'src', 'maps')
boxes = json.load(open(os.path.join(R, 'arena-boxes.json')))['boxes']
ents = json.load(open(os.path.join(R, 'arena-entities.json')))
EYE, TORSO, TALL = 53.0, 36.0, 96.0
tall = [b for b in boxes if b[5] - b[2] >= TALL]

def seg_box(p, q, b):
    t0, t1 = 0.0, 1.0
    for i in range(3):
        d = q[i] - p[i]
        lo, hi = b[i], b[i + 3]
        if abs(d) < 1e-9:
            if p[i] < lo or p[i] > hi: return None
            continue
        a, c = (lo - p[i]) / d, (hi - p[i]) / d
        if a > c: a, c = c, a
        t0, t1 = max(t0, a), min(t1, c)
        if t0 > t1: return None
    return t0

def first_hit(p, q, bs):
    best = None
    for b in bs:
        t = seg_box(p, q, b)
        if t is not None and (best is None or t < best): best = t
    return best

def los(a, v):
    p = (a[0], a[1], a[2] + EYE); q = (v[0], v[1], v[2] + TORSO)
    return first_hit(p, q, boxes) is None

def west_block(pt):
    """Distance along -x (toward the sun) from the torso point to the first tall box, or None."""
    p = (pt[0], pt[1], pt[2] + TORSO); q = (p[0] - 4096.0, p[1], p[2])
    t = first_hit(p, q, tall)
    return None if t is None else t * 4096.0

anchors = [tuple(s) for s in ents['spawnsA']] + [tuple(s) for s in ents['spawnsB']] \
    + [tuple(p['origin']) for p in ents['pickups']]

# Standable floor points on a 128u grid (hull +-16, 72 high clear, floor = a box top), so the set
# is not limited to spawn/pickup clusters. Deterministic, geometry only.
def standable():
    xs = [b[0] for b in boxes] + [b[3] for b in boxes]; ys = [b[1] for b in boxes] + [b[4] for b in boxes]
    out = []
    x0, x1, y0, y1 = int(min(xs)) // 128 * 128, int(max(xs)), int(min(ys)) // 128 * 128, int(max(ys))
    for x in range(x0, x1, 128):
        for y in range(y0, y1, 128):
            tops = sorted({b[5] for b in boxes if b[0] <= x <= b[3] and b[1] <= y <= b[4] and b[5] <= 300})
            for z in tops:
                free = all(not (b[0] < x + 16 and b[3] > x - 16 and b[1] < y + 16 and b[4] > y - 16 and b[5] > z + 1 and b[2] < z + 72) for b in boxes)
                if free: out.append((float(x), float(y), float(z)))
    return out
anchors = sorted(set(anchors) | set(standable()))
info = {a: west_block(a) for a in anchors}
H = lambda *a: hashlib.sha256(repr(a).encode()).hexdigest()
dist = lambda a, b: ((a[0]-b[0])**2 + (a[1]-b[1])**2 + (a[2]-b[2])**2) ** .5

def pick(name, cond, n):
    cands = [(a, v) for v in anchors for a in anchors if a != v and dist(a, v) >= 64 and los(a, v) and cond(a, v)]
    cands.sort(key=lambda av: H(name, av))
    out, used = [], set()
    for a, v in cands:
        if v in used: continue
        used.add(v); out.append((name, a, v))
        if len(out) == n: break
    return out

W = lambda a: info[a] if info[a] is not None else 1e9
SHADE, OPEN = 192, 1024  # blocker within SHADE u west = shade candidate; beyond OPEN u = lit candidate
pairs = []
pairs += pick('A-deep-shade-victim-lit-attacker', lambda a, v: W(v) <= SHADE and W(a) >= OPEN, 6)
pairs += pick('B-lit-victim-shade-attacker', lambda a, v: W(a) <= SHADE and W(v) >= OPEN, 6)
pairs += pick('C-boundary-ladder', lambda a, v: SHADE < W(v) <= 640 and W(a) >= OPEN, 6)
pairs += pick('D-long-sightline', lambda a, v: dist(a, v) >= 1500, 6)
out = []
for i, (c, a, v) in enumerate(pairs, 1):
    out.append(dict(id=i, cat=c, attacker=a, victim=v, dist=round(dist(a, v)), vic_west_block=round(W(v)), att_west_block=round(W(a))))
json.dump(out, sys.stdout, indent=1)
