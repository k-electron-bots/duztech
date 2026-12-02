import struct,sys,collections
d=open('arena.bsp','rb').read()
ver=struct.unpack('<i',d[:4])[0]
L=[struct.unpack('<ii',d[4+8*i:12+8*i]) for i in range(15)]
def lump(i):o,l=L[i];return d[o:o+l]
print('version',ver,[(i,l) for i,(o,l) in enumerate(L)])
ents=lump(0).decode('latin1').strip('\x00')
import re
E=[]
for blk in re.findall(r'\{([^}]*)\}',ents):
    E.append(dict(re.findall(r'"([^"]*)"\s+"([^"]*)"',blk)))
c=collections.Counter(e.get('classname') for e in E);print(c)
for e in E:
    if e.get('classname','') not in ('worldspawn',) and 'origin' in e: print(e['classname'],e['origin'],e.get('angles',''),e.get('model',''))
print([e for e in E if e['classname']=='worldspawn'])
tex=lump(2);n=struct.unpack('<i',tex[:4])[0]
names=[]
for i in range(n):
    off=struct.unpack('<i',tex[4+4*i:8+4*i])[0]
    names.append(tex[off:off+16].split(b'\0')[0].decode())
print(names)
V=[struct.unpack('<fff',lump(3)[i:i+12]) for i in range(0,len(lump(3)),12)]
xs=[v[0] for v in V];ys=[v[1] for v in V];zs=[v[2] for v in V]
print('bounds',min(xs),max(xs),min(ys),max(ys),min(zs),max(zs))
M=lump(14);print('models',len(M)//64)
for i in range(len(M)//64):
    print(struct.unpack('<9f',M[i*64:i*64+36]))
