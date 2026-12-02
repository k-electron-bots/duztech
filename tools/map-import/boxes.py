import struct,numpy as np,json
from scipy import ndimage
from scipy.spatial import cKDTree
d=open('arena.bsp','rb').read()
L=[struct.unpack('<ii',d[4+8*i:12+8*i]) for i in range(15)]
def lump(i):o,l=L[i];return d[o:o+l]
R=8
s=np.load('solid8.npy')
mn=np.array([-3088,-1344,-389])
# textures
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
    pts=[]
    for k in range(ne):
        e=SE[fe+k];pts.append(V[E[abs(e)][0 if e>0 else 1]])
    pts=np.array(pts)
    for t in range(1,ne-1):
        a,b,c=pts[0],pts[t],pts[t+1]
        area=np.linalg.norm(np.cross(b-a,c-a))/2
        m=max(3,int(area/(6*6)))
        r=np.random.RandomState(i*7+t).rand(m,2);f=r.sum(1)>1;r[f]=1-r[f]
        P=a+r[:,0:1]*(b-a)+r[:,1:2]*(c-a);samples.append(P);smat+= [name]*m
S=np.concatenate(samples);kd=cKDTree(S)
MATS=sorted(set(smat));mid={m:i for i,m in enumerate(MATS)};sm=np.array([mid[m] for m in smat])
print(MATS)
air=~s
near=ndimage.binary_dilation(air,structure=np.ones((3,3,3),bool),iterations=2)
keep=s&near
idx=np.argwhere(keep)
cent=mn+(idx+0.5)*R
_,nn=kd.query(cent)
mat=np.full(s.shape,-1,np.int16)
mat[tuple(idx.T)]=sm[nn]
# greedy merge
used=np.zeros(s.shape,bool);boxes=[]
nx,ny,nz=s.shape
for i,j,k in idx:
    if used[i,j,k]:continue
    m=mat[i,j,k]
    i2=i
    while i2+1<nx and not used[i2+1,j,k] and mat[i2+1,j,k]==m:i2+=1
    j2=j
    while j2+1<ny and (not used[i:i2+1,j2+1,k].any()) and (mat[i:i2+1,j2+1,k]==m).all():j2+=1
    k2=k
    while k2+1<nz and (not used[i:i2+1,j:j2+1,k2+1].any()) and (mat[i:i2+1,j:j2+1,k2+1]==m).all():k2+=1
    used[i:i2+1,j:j2+1,k:k2+1]=True
    lo=mn+np.array([i,j,k])*R;hi=mn+np.array([i2+1,j2+1,k2+1])*R
    boxes.append([*lo.tolist(),*hi.tolist(),int(m)])
print(len(boxes))
json.dump({'materials':MATS,'boxes':boxes},open('boxes.json','w'))
