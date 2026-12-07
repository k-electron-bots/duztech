"""Oracle boundary probe: vertical contents columns through the REAL aim_duztec.bsp at the arena lips and along the floor
edges, for hull 0 (point, render nodes) and hulls 1-3 (clip hulls).

Source of the map (not committed, license CC BY-NC-ND 4.0):
  zip  aim_duztec_bbd06.zip, md5 82d3367a524a86ff01a9c204650784bf, from https://gamebanana.com/dl/463217
       (page https://gamebanana.com/mods/94361)
  bsp  aim_duztec.bsp extracted from that zip (`unzip aim_duztec_bbd06.zip aim_duztec.bsp`), md5 d7acceed15d31d80285eb400c5ebc435
Usage: python3 boundary_probe.py aim_duztec.bsp out.json
Output: packages/sim/test/fixtures/oracle/boundary-probe/columns.json"""
import json, struct, sys
d = open(sys.argv[1], 'rb').read()
L = [struct.unpack_from('<ii', d, 4 + 8 * i) for i in range(15)]
def lump(i, fmt):
    o, l = L[i]; sz = struct.calcsize(fmt)
    return [struct.unpack_from(fmt, d, o + k * sz) for k in range(l // sz)]
planes = lump(1, '<ffffi'); nodes = lump(5, '<ihh6hHH'); clip = lump(9, '<ihh'); leaves = lump(10, '<ii6hHH4B'); models = lump(14, '<9f4iiii')
heads = models[0][9:13]
def dist(pl, p): return pl[0] * p[0] + pl[1] * p[1] + pl[2] * p[2] - pl[3]
def contents(hull, p):
    if hull == 0:
        n = heads[0]
        while n >= 0:
            nd = nodes[n]; n = nd[1] if dist(planes[nd[0]], p) >= 0 else nd[2]
        return leaves[-n - 1][0]
    n = heads[hull]
    while n >= 0:
        nd = clip[n]; n = nd[1] if dist(planes[nd[0]], p) >= 0 else nd[2]
    return n
def column(x, y, hull, top=3000, bot=-3000, step=2):
    out = []; prev = None; z = top
    while z >= bot:
        c = contents(hull, (x, y, z))
        if c != prev: out.append([z, c]); prev = c
        z -= step
    return out
pts = []
named = {
  'east lip (-891,-243) judge pin': (-891, -243), 'east (-881,-63) 2017/1001': (-881, -63), 'east (-913,-61) 2012/1000': (-913, -61),
  'east (-891,-103) 2011/1001': (-891, -103), 'west (-2852,-45) bot fell here': (-2852, -45), 'west (-2700,-44) 2008/1002': (-2700, -44),
  'west (-2657,37) 2008/1103': (-2657, 37), 'west (-2517,-1040) 2011/1101': (-2517, -1040), 'south (-2040,-1036) 2008/1004': (-2040, -1036),
}
for k, (x, y) in named.items(): pts.append({'name': k, 'x': x, 'y': y})
for y in range(-1000, 1001, 100):
    for x in (-900, -860, -2680, -2720): pts.append({'name': 'edge-grid', 'x': x, 'y': y})
for x in range(-2700, -860, 100):
    for y in (-1000, -1040, 940, 1000): pts.append({'name': 'edge-grid', 'x': x, 'y': y})
for p in pts: p['col'] = {str(h): column(p['x'], p['y'], h) for h in range(4)}
json.dump({'map': 'aim_duztec', 'bsp_md5': 'd7acceed15d31d80285eb400c5ebc435', 'zip': 'aim_duztec_bbd06.zip', 'zip_md5': '82d3367a524a86ff01a9c204650784bf', 'zip_url': 'https://gamebanana.com/dl/463217', 'entity_lump': 'worldspawn, light_environment 1, info_player_start 18, info_player_deathmatch 20, armoury_entity 32, infodecal 16; no trigger_* or func_* entities; the BSP has exactly 1 model (the world)', 'contents': '-1 empty, -2 solid, -3 water, -6 sky', 'heads': list(heads), 'points': pts}, open(sys.argv[2], 'w'), separators=(',', ':'))
print(len(pts), 'points')
