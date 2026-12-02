import struct,numpy as np,json,sys
from scipy import ndimage
d=open('arena.bsp','rb').read()
L=[struct.unpack('<ii',d[4+8*i:12+8*i]) for i in range(15)]
def lump(i):o,l=L[i];return d[o:o+l]
planes=np.frombuffer(lump(1),dtype=np.dtype([('n','<f4',3),('d','<f4'),('t','<i4')]))
nodes=np.frombuffer(lump(5),dtype=np.dtype([('p','<i4'),('c','<i2',2),('mn','<i2',3),('mx','<i2',3),('f','<u2'),('nf','<u2')]))
leaves=np.frombuffer(lump(10),dtype=np.dtype([('c','<i4'),('v','<i4'),('mn','<i2',3),('mx','<i2',3),('m','<u2'),('nm','<u2'),('amb','u1',4)]))
head=struct.unpack('<i',lump(14)[36:40])[0]
R=int(sys.argv[1]) if len(sys.argv)>1 else 8
mn=np.array([-3088,-1344,-389]);mx=np.array([-488,1152,449])
g=[np.arange(mn[i]+R/2,mx[i],R) for i in range(3)]
X,Y,Z=np.meshgrid(*g,indexing='ij')
P=np.stack([X.ravel(),Y.ravel(),Z.ravel()],1).astype(np.float32)
n=len(P);cur=np.full(n,head,dtype=np.int32)
while True:
    act=cur>=0
    if not act.any():break
    idx=np.where(act)[0]
    nd=nodes[cur[idx]]
    pl=planes[nd['p']]
    dist=(P[idx]*pl['n']).sum(1)-pl['d']
    side=(dist<0).astype(int)
    cur[idx]=nd['c'][np.arange(len(idx)),side]
leaf=-cur-1
cont=leaves['c'][leaf]
print({int(c):int((cont==c).sum()) for c in np.unique(cont)})
solid=(cont==-2).reshape(X.shape)
print(solid.shape,solid.sum())
np.save('solid%d.npy'%R,solid)
