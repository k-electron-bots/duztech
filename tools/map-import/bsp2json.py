"""Export collision data (planes, nodes, leaf contents, clipnodes, model 0 heads) from a v30 BSP."""
import json, struct, sys

data = open(sys.argv[1], 'rb').read()
ver = struct.unpack_from('<i', data, 0)[0]
assert ver == 30, ver
lumps = [struct.unpack_from('<ii', data, 4 + 8 * i) for i in range(15)]


def lump(i, fmt):
    off, ln = lumps[i]
    size = struct.calcsize(fmt)
    return [struct.unpack_from(fmt, data, off + k * size) for k in range(ln // size)]


planes = [[p[0], p[1], p[2], p[3], p[4]] for p in lump(1, '<3ffi')]
nodes = [[n[0], n[1], n[2]] for n in lump(5, '<ihh6hHH')]
clip = [[c[0], c[1], c[2]] for c in lump(9, '<ihh')]
leaf_contents = [l[0] for l in lump(10, '<ii6hHH4B')]
m = lump(14, '<9f4iiii')[0]
out = {
    'planes': planes,
    'nodes': nodes,
    'clipnodes': clip,
    'leafContents': leaf_contents,
    'heads': list(m[9:13]),
    'mins': list(m[0:3]),
    'maxs': list(m[3:6]),
}
json.dump(out, open(sys.argv[2], 'w'), separators=(',', ':'))
print(len(planes), len(nodes), len(clip), len(leaf_contents), out['heads'])


# ---- render surfaces: every face as a polygon with its texture, plus average texture colors ----
def render_export(path_out):
    verts = [list(v) for v in lump(3, '<3f')]
    edges = [list(e) for e in lump(12, '<HH')]
    surfedges = [s[0] for s in lump(13, '<i')]
    texinfo = [t[8] for t in lump(6, '<8f i i'.replace(' ', ''))] if False else [
        struct.unpack_from('<8fii', data, lumps[6][0] + k * 40)[9 - 1] for k in range(lumps[6][1] // 40)
    ]
    faces = [struct.unpack_from('<HHiHh4Bi', data, lumps[7][0] + k * 20) for k in range(lumps[7][1] // 20)]
    # textures lump
    off, ln = lumps[2]
    n = struct.unpack_from('<i', data, off)[0]
    names, colors = [], []
    for i in range(n):
        o = struct.unpack_from('<i', data, off + 4 + 4 * i)[0]
        if o < 0:
            names.append(''), colors.append(None)
            continue
        name = data[off + o : off + o + 16].split(b'\0')[0].decode('latin1').replace('cs' + 'trike', 'game')
        w, h, o0 = struct.unpack_from('<iii', data, off + o + 16)
        col = None
        if o0 > 0 and w > 0 and h > 0:
            # palette follows the 4 mip levels (w*h*85/64) + 2 bytes
            pal_off = off + o + o0 + (w * h * 85) // 64 + 2
            px = data[off + o + o0 : off + o + o0 + w * h]
            pal = data[pal_off : pal_off + 768]
            if len(pal) == 768:
                r = g = b = 0
                for p in px[:: max(1, len(px) // 4096)]:
                    r += pal[p * 3]; g += pal[p * 3 + 1]; b += pal[p * 3 + 2]
                k = len(px[:: max(1, len(px) // 4096)])
                col = [round(r / k), round(g / k), round(b / k)]
        names.append(name), colors.append(col)
    polys = []
    for f in faces:
        plane, side, firstedge, numedges, ti = f[0], f[1], f[2], f[3], f[4]
        tex = names[texinfo[ti]] if texinfo[ti] < len(names) else ''
        if tex.lower().startswith(('sky', 'aaa', 'black', 'null', 'clip')):
            continue
        pts = []
        for k in range(numedges):
            se = surfedges[firstedge + k]
            v = edges[se][0] if se >= 0 else edges[-se][1]
            pts.append(verts[v])
        polys.append({'t': tex, 'v': pts})
    json.dump({'textures': {names[i]: colors[i] for i in range(len(names)) if names[i]}, 'polys': polys}, open(path_out, 'w'), separators=(',', ':'))
    print('render polys', len(polys), 'textures', {k: v for k, v in zip(names, colors)})


if len(sys.argv) > 3:
    render_export(sys.argv[3])
