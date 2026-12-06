"""Gate: new pose_grid boxes (+uniform DELTA) vs every binary LINE frac/hg in melee-stab-linepath (yaw 0 and 180 cells, gait=aim-10.55).
usage: python3 live_pose_gate.py [urban.mdl] [delta]"""
import sys,math,os,re,glob; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); 
import numpy as np, itertools
import live_pose as L

def _ray(bx,o,dv):
    best=None
    for g,b,R,t,mn,mx in bx:
        lo=R.T@(o-t); ld=R.T@dv; t0,t1=0,1e9; ok=True
        for k in range(3):
            if abs(ld[k])<1e-12:
                if lo[k]<mn[k] or lo[k]>mx[k]: ok=False;break
            else:
                a,bb=(mn[k]-lo[k])/ld[k],(mx[k]-lo[k])/ld[k]
                if a>bb:a,bb=bb,a
                t0=max(t0,a);t1=min(t1,bb)
                if t0>t1: ok=False;break
        if ok and (best is None or t0<best[0]): best=(t0,g,b)
    return best
class PP: ray=staticmethod(_ray)
p=sys.argv[1] if len(sys.argv)>1 else os.path.expanduser('~/rig/hlds/cstrike/models/player/urban/urban.mdl')
DELTA=float(sys.argv[2]) if len(sys.argv)>2 else 0.8   # uniform bone-space box inflation fitted on the 41 stab-linepath cells
D=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../packages/sim/test/fixtures/oracle/melee-stab-linepath/')
org=np.array([-1152,-896,-27.9688])
def boxes_for(b0,b1,gy,mp):
    d,b,h,m=L.pose_grid(p,b0,b1,gy,mp)
    out=[]
    for hb in L.H.load(p)[2]:
        if hb['group']==8: continue
        mm=np.array([[m[hb['bone']][r][c] for c in range(4)] for r in range(3)])
        out.append((hb['group'],hb['bone'],mm[:,:3],mm[:,3]-np.array([0,0,36.0]),np.array(hb['bbmin'])-DELTA,np.array(hb['bbmax'])+DELTA))
    return out
res=[]
for f in sorted(glob.glob(D+'*.trace.txt')):
    n=os.path.basename(f)[:-10]
    m=re.match(r'(?:(stab|unp|ext|y180)-)?(?:(y180)-)?d(\d+)-p(-?\d+)',n) 
    mm=re.match(r'(stab|unp|ext-y180|y180)-d(\d+)-p(-?\d+)',n)
    if not mm: continue
    kind,dd,pp=mm.group(1),int(mm.group(2)),int(mm.group(3))
    yaw=180 if 'y180' in kind else 0
    line=[l for l in open(f) if 'DUZKNIFE Stab LINE' in l]
    if not line: continue
    lm=re.search(r'frac=([\d.]+) hg=(\d+)',line[0]); ef,eh=float(lm[1]),int(lm[2])
    # rig artifact (see docs): victim pin teleports origin from spawn (-2368,-672) -> heading atan2(-224,1216)=-10.437 enters the MOVING gait branch;
    # gait yaw = heading, flipped by 180 when the view differs by more than 120 deg (CalculateYawBlend)
    h=-10.437; dif=(yaw-h+180)%360-180
    gy=h-180 if dif>120 else (h+180 if dif<-120 else h)
    bx=boxes_for(113,127,gy,0)
    ax=-1152-dd if yaw==0 else -1152-dd
    eye=np.array([ax,-896,-10.969])-org
    pr=math.radians(pp); dvec=np.array([math.cos(pr),0,-math.sin(pr)])*32
    r=PP.ray(bx,eye,dvec) if True else None
    # PP.ray clamps t to [0,1e9]; line is [0,1]
    got=(round(r[0],3),r[1]) if r and r[0]<=1 else (1.0,0)
    res.append((n,ef,eh,got[0],got[1]))
bad=[x for x in res if x[2]!=x[4] or abs(x[1]-x[3])>0.04]
for x in res: print(('BAD ' if x in bad else 'ok  ')+'%-22s bin frac %.3f hg %d | new frac %.3f hg %d'%x)
print(len(res),'cells',len(bad),'bad')
