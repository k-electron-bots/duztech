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
