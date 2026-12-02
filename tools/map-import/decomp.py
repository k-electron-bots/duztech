import struct,numpy as np,re,json,itertools
d=open('arena.bsp','rb').read()
L=[struct.unpack('<ii',d[4+8*i:12+8*i]) for i in range(15)]
def lump(i):o,l=L[i];return d[o:o+l]
planes=np.frombuffer(lump(1),dtype=np.dtype([('n','<f4',3),('d','<f4'),('t','<i4')]))
nodes=np.frombuffer(lump(5),dtype=np.dtype([('p','<i4'),('c','<i2',2),('mn','<i2',3),('mx','<i2',3),('f','<u2'),('nf','<u2')]))
leaves=np.frombuffer(lump(10),dtype=np.dtype([('c','<i4'),('v','<i4'),('mn','<i2',3),('mx','<i2',3),('m','<u2'),('nm','<u2'),('amb','u1',4)]))
head=struct.unpack('<i',lump(14)[36:40])[0]
MN=np.array([-3088,-1344,-389.]);MX=np.array([-488,1152,449.])
# bounding half-spaces (n.x <= d)
bound=[]
for a in range(3):
    n=np.zeros(3);n[a]=1;bound.append((n.copy(),MX[a]));n[a]=-1;bound.append((n.copy(),-MN[a]))
cells=[]
def walk(ni,hs):
    if ni<0:
        lf=-ni-1
        if leaves['c'][lf]==-2: cells.append(list(hs))
        return
    nd=nodes[ni];pl=planes[nd['p']];n=np.array(pl['n'],float);dd=float(pl['d'])
    walk(int(nd['c'][0]),hs+[(-n,-dd)])   # front: n.x>=d  -> -n.x<=-d
    walk(int(nd['c'][1]),hs+[(n,dd)])     # back: n.x<=d
walk(head,list(bound))
print('solid cells',len(cells))
def verts(hs):
    P=[]
    for i,j,k in itertools.combinations(range(len(hs)),3):
        A=np.array([hs[i][0],hs[j][0],hs[k][0]])
        if abs(np.linalg.det(A))<1e-6:continue
        x=np.linalg.solve(A,[hs[i][1],hs[j][1],hs[k][1]])
        if all(np.dot(n,x)<=dd+1e-3 for n,dd in hs):P.append(x)
    return np.array(P)
vol=0;out=[];nonaxial=0
for hs in cells:
    hs=[h for h in hs]
    P=verts(hs)
    if len(P)<4:continue
    lo=P.min(0);hi=P.max(0)
    box_vol=float(np.prod(hi-lo))
    axial=all(np.count_nonzero(np.abs(n)>1e-4)==1 for n,_ in hs if True) if False else None
    from scipy.spatial import ConvexHull
    try:v=ConvexHull(P).volume
    except Exception:v=0
    vol+=v
    isbox=abs(v-box_vol)<1e-2*max(box_vol,1)
    if not isbox:nonaxial+=1
    out.append({'min':lo.round(2).tolist(),'max':hi.round(2).tolist(),'box':isbox,'vol':round(v,1),'planes':[[n.round(5).tolist(),round(float(dd),3)] for n,dd in hs]})
print('cells kept',len(out),'non-box cells',nonaxial,'total solid volume',round(vol))
json.dump(out,open('cells.json','w'))
# voxel cross-check
s=np.load('solid8.npy');print('voxel solid volume',int(s.sum())*512)
# .map output
def three_pts(n,dd):
    n=np.array(n,float);c=n*dd/np.dot(n,n)
    a=np.cross(n,[0,0,1] if abs(n[2])<0.9 else [1,0,0]);a/=np.linalg.norm(a);b=np.cross(n,a);b/=np.linalg.norm(b)
    return [c,c+a*64,c+b*64]
with open('arena.decompiled.map','w') as f:
    f.write('// decompiled from arena.bsp by tools/map-import/decomp.py (BSP2MAP method: solid-leaf cells from the node tree)\n')
    f.write('{\n"classname" "worldspawn"\n"mapversion" "220"\n')
    for c in out:
        f.write('{\n')
        for n,dd in c['planes']:
            p=three_pts(n,dd)
            # winding so normal faces outward
            f.write('( %s ) ( %s ) ( %s ) SOLID [ 1 0 0 0 ] [ 0 -1 0 0 ] 0 1 1\n'%tuple(' '.join('%g'%round(float(x),3) for x in q) for q in (p[0],p[2],p[1])))
        f.write('}\n')
    f.write('}\n')
