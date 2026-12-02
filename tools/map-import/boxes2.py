"""Exact map boxes from decomp.py cells. Box cells stay exact; slanted cells are voxelized at 4 units."""
import struct,numpy as np,json
from scipy.spatial import cKDTree
exec(open('boxes.py').read().split('S=np.concatenate')[0].split("R=8")[0])  # imports + lump helpers
R=4
d=open('arena.bsp','rb').read()
L=[struct.unpack('<ii',d[4+8*i:12+8*i]) for i in range(15)]
def lump(i):o,l=L[i];return d[o:o+l]
tex=lump(2);n=struct.unpack('<i',tex[:4])[0];names=[]
for i in range(n):
    off=struct.unpack('<i',tex[4+4*i:8+4*i])[0];names.append(tex[off:off+16].split(b'\0')[0].decode().lstrip('-0123456789+!'))
tinfo=lump(6);ti=[struct.unpack('<8f',tinfo[i*40:i*40+32])+struct.unpack('<ii',tinfo[i*40+32:i*40+40]) for i in range(len(tinfo)//40)]
V=np.frombuffer(lump(3),dtype='<f4').reshape(-1,3)
E=np.frombuffer(lump(12),dtype='<u2').reshape(-1,2)
SE=np.frombuffer(lump(13),dtype='<i4')
F=lump(7);samples=[];smat=[]
for i in range(len(F)//20):
    pl,side,fe,ne,tx=struct.unpack('<HHiHH',F[i*20:i*20+12])
    name=names[ti[tx][8]]
    if name in('sky',''):continue
    pts=np.array([V[E[abs(SE[fe+k])][0 if SE[fe+k]>0 else 1]] for k in range(ne)])
    for t in range(1,ne-1):
        a,b,c=pts[0],pts[t],pts[t+1]
        area=np.linalg.norm(np.cross(b-a,c-a))/2;m=max(3,int(area/36))
        r=np.random.RandomState(i*7+t).rand(m,2);f=r.sum(1)>1;r[f]=1-r[f]
        samples.append(a+r[:,0:1]*(b-a)+r[:,1:2]*(c-a));smat+=[name]*m
S=np.concatenate(samples);kd=cKDTree(S)
MATS=sorted(set(smat));mid={m:i for i,m in enumerate(MATS)};sm=np.array([mid[m] for m in smat])
def mat_at(p):
    return int(sm[kd.query(p)[1]])
cells=json.load(open('cells.json'))
boxes=[]
for c in cells:
    lo=np.array(c['min']);hi=np.array(c['max'])
    if c['box']:
        cx=(lo+hi)/2
        top=mat_at([cx[0],cx[1],hi[2]]);sides=[mat_at(p) for p in ([lo[0],cx[1],cx[2]],[hi[0],cx[1],cx[2]],[cx[0],lo[1],cx[2]],[cx[0],hi[1],cx[2]])]
        side=max(set(sides),key=sides.count)
        boxes.append([*lo.round(2).tolist(),*hi.round(2).tolist(),top,side])
    else:
        g=[np.arange(lo[i]+R/2,hi[i],R) for i in range(3)]
        X,Y,Z=np.meshgrid(*g,indexing='ij');P=np.stack([X.ravel(),Y.ravel(),Z.ravel()],1)
        ok=np.ones(len(P),bool)
        for nrm,dd in c['planes']:ok&=(P@np.array(nrm))<=dd+1e-6
        sol=np.zeros(X.shape,bool);sol.ravel()[:]=ok
        used=np.zeros(X.shape,bool);nx,ny,nz=sol.shape
        for i,j,k in np.argwhere(sol):
            if used[i,j,k]:continue
            i2=i
            while i2+1<nx and sol[i2+1,j,k] and not used[i2+1,j,k]:i2+=1
            j2=j
            while j2+1<ny and sol[i:i2+1,j2+1,k].all() and not used[i:i2+1,j2+1,k].any():j2+=1
            k2=k
            while k2+1<nz and sol[i:i2+1,j:j2+1,k2+1].all() and not used[i:i2+1,j:j2+1,k2+1].any():k2+=1
            used[i:i2+1,j:j2+1,k:k2+1]=True
            b0=lo+np.array([i,j,k])*R;b1=lo+np.array([i2+1,j2+1,k2+1])*R
            cx=(b0+b1)/2;m=mat_at([cx[0],cx[1],b1[2]])
            boxes.append([*b0.round(2).tolist(),*b1.round(2).tolist(),m,m])
print(len(boxes),'boxes from',len(cells),'cells')
json.dump({'materials':MATS,'boxes':boxes},open('boxes2.json','w'))
