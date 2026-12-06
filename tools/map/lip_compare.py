import sys,os,json,pickle; sys.path.insert(0,'/tmp/lip')
import bsp
b=bsp.B(os.path.expanduser('~/rig/hlds/cstrike/maps/aim_duztec.bsp'))
bx=json.load(open('boxes.json'))['boxes']
def fb(x,y):
    out=[];prev=None;z=460.0
    while z>-400:
        c=b.pc(1,(x,y,z))
        if prev!=-2 and c==-2 and prev is not None:
            lo,hi=z,z+2.0
            for _ in range(7):
                mid=(lo+hi)/2
                if b.pc(1,(x,y,mid))==-2: lo=mid
                else: hi=mid
            out.append(round(hi-36,1))
        prev=c; z-=2.0
    return out
def fx(x,y):
    iv=sorted((bb[2],bb[5]) for bb in bx if bb[0]<=x<=bb[3] and bb[1]<=y<=bb[4]); m=[]
    for a,c in iv:
        if m and a<=m[-1][1]+1e-6: m[-1][1]=max(m[-1][1],c)
        else: m.append([a,c])
    return sorted([c for a,c in m],reverse=True)
G={}
for x in range(-3080,-480,32):
    for y in range(-1336,1150,32):
        G[(x,y)]=(fb(x,y),fx(x,y))
pickle.dump(G,open('G.pkl','wb')); print(len(G))
