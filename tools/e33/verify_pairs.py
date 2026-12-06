#!/usr/bin/env python3
"""E33 pinned verification pass (docs/adr/0004-fidelity-ledger.md, 'Pinned verification pass').
Runs ONLY on derived route-(a) light values; never reads raw map data. Derived numbers stay private.

Input (--light FILE, kept outside the repo): JSON {"light": {"x,y,z": value}} where value is the
3x3 small-area average (8u spacing, plane facing the attacker, centred on victim feet z+36)
for every standable-grid point and every victim probe. Keys are feet coordinates as ints.
Because the 3x3 plane faces the attacker, a point used as victim for several attackers needs one
value per (attacker, victim): use key "ax,ay,az>x,y,z" for pair-specific values; the bare key
is the grid value (facing-independent, used for the quartile bands).

Steps: 1 values at probes + grid. 2 bands: A bottom quartile, B top quartile, C middle band, D exempt.
3 fill: category with < 4 of 6 confirmed gets topped up by the same sha256 order with the band
condition replacing the geometric one (confirmed pairs never move). 4 human subset by rule.
5 per-category victim-z distribution in the report.
Run: python3 verify_pairs.py --light /path/private.json [--out report.json]"""
import argparse, contextlib, io, json, statistics, sys
with contextlib.redirect_stdout(io.StringIO()):
    import select_pairs as sp

ap = argparse.ArgumentParser()
ap.add_argument('--light', required=True)
ap.add_argument('--out')
a = ap.parse_args()
L = json.load(open(a.light))['light']
K = lambda p: ','.join(str(int(round(c))) for c in p)
def val(att, vic):
    return L.get(K(att) + '>' + K(vic), L.get(K(vic)))

grid = [p for p in sp.anchors if K(p) in L]
vals = sorted(L[K(p)] for p in grid)
if len(vals) < 8: sys.exit('need grid values for the standable grid (found %d)' % len(vals))
q = lambda f: vals[min(len(vals) - 1, int(f * len(vals)))]
q1, q3 = q(0.25), q(0.75)
band = lambda v: 'A' if v <= q1 else ('B' if v >= q3 else 'C')
want = {'A': 'A-deep-shade-victim-lit-attacker', 'B': 'B-lit-victim-shade-attacker', 'C': 'C-boundary-ladder'}

# pinned 24 pairs: re-derive by the same deterministic script (positions immutable)
pinned = []
for i, (c, at, vi) in enumerate(sp.pairs, 1):
    pinned.append(dict(id=i, cat=c, att=at, vic=vi))

report = {'q1': q1, 'q3': q3, 'grid_n': len(vals), 'pairs': [], 'categories': {}}
confirmed = {k: [] for k in 'ABCD'}
for p in pinned:
    k = p['cat'][0]
    v = val(p['att'], p['vic'])
    ok = True if k == 'D' else (v is not None and band(v) == k)
    p['light'] = v; p['confirmed'] = ok
    if ok: confirmed[k].append(p)
# fill rule
for k in 'ABC':
    if len(confirmed[k]) < 4:
        used = {q_['vic'] for q_ in confirmed[k]}
        cands = [(at, vi) for vi in sp.anchors if K(vi) in L for at in sp.anchors
                 if at != vi and sp.dist(at, vi) >= 64 and sp.los(at, vi)]
        cands = [(at, vi) for at, vi in cands if (val(at, vi) is not None and band(val(at, vi)) == k)]
        cands.sort(key=lambda av: sp.H(want[k], av))
        for at, vi in cands:
            if vi in used: continue
            used.add(vi)
            confirmed[k].append(dict(id=None, cat=want[k], att=at, vic=vi, light=val(at, vi), confirmed=True, filled=True))
            if len(confirmed[k]) == 6: break
# human subset by the pinned rule: 2 deepest-shade A (smallest victim west-blocker), B smallest attacker west-blocker,
# C smallest and largest victim west-blocker, longest D; all among CONFIRMED pairs
def pick_rule():
    sel = []
    A = sorted(confirmed['A'], key=lambda p: sp.W(p['vic']))[:2]  # pinned rule: smallest victim west-blocker
    B = sorted(confirmed['B'], key=lambda p: sp.W(p['att']))[:1]
    C = sorted(confirmed['C'], key=lambda p: sp.W(p['vic']))
    D = sorted(confirmed['D'], key=lambda p: -sp.dist(p['att'], p['vic']))[:1]
    return A + B + ([C[0]] if len(C) == 1 else [C[0], C[-1]] if C else []) + D
subset = pick_rule()
for k in 'ABCD':
    zs = [p['vic'][2] for p in confirmed[k]]
    report['categories'][k] = dict(n=len(confirmed[k]), confirmed_original=len([p for p in confirmed[k] if not p.get('filled')]),
        victim_z={str(z): zs.count(z) for z in sorted(set(zs))}, light_mean=(statistics.mean([p['light'] for p in confirmed[k] if p['light'] is not None]) if k != 'D' and confirmed[k] else None))
report['pairs'] = [dict(id=p['id'], cat=p['cat'], att=p['att'], vic=p['vic'], light=p['light'], confirmed=p['confirmed']) for p in pinned]
report['final_pairs'] = [dict(id=p['id'], cat=p['cat'], att=p['att'], vic=p['vic'], filled=bool(p.get('filled'))) for k in 'ABCD' for p in confirmed[k]]
import math
def view(p):
    e = (p['att'][0], p['att'][1], p['att'][2] + sp.EYE); t = (p['vic'][0], p['vic'][1], p['vic'][2] + sp.TORSO)
    d = [t[i] - e[i] for i in range(3)]
    yaw = math.degrees(math.atan2(d[1], d[0])); pitch = -math.degrees(math.atan2(d[2], math.hypot(d[0], d[1])))
    return dict(feet=p['att'], eye=e, yaw=round(yaw, 2), pitch=round(pitch, 2), victim_feet=p['vic'], victim_torso=t)
# Standing probe only (pinned). yaw/pitch in engine convention (pitch positive = looking down).
report['human_subset'] = [dict(id=p['id'], cat=p['cat'], **view(p)) for p in subset]
json.dump(report, open(a.out, 'w') if a.out else sys.stdout, indent=1, default=list)
