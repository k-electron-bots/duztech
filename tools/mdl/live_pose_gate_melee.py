"""Gate B (geometric, line path only): melee stab fixtures (att/vic poses from the out.csv rows, victim gait per the pin-teleport recipe) vs binary damage.
Hull fallback and swing cells are not modeled here."""
import sys,os,math,re,glob; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import numpy as np, live_pose as L
p=os.path.expanduser('~/rig/hlds/cstrike/models/player/urban/urban.mdl')
DELTA=0.8
HBS=L.H.load(p)[2]
def boxes(b0,b1,gy,mp):
    d,b,h,m=L.pose_grid(p,b0,b1,gy,mp); out=[]
    for hb in HBS:
        if hb['group']==8: continue
        mm=np.array([[m[hb['bone']][r][c] for c in range(4)] for r in range(3)])
        out.append((hb['group'],hb['bone'],mm[:,:3],mm[:,3]-np.array([0,0,36.0]),np.array(hb['bbmin'])-DELTA,np.array(hb['bbmax'])+DELTA))
    return out
def ray(bx,o,dv):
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
D=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../packages/sim/test/fixtures/oracle/melee/')
import csv
MULT={1:4,2:1,3:1.25,4:1,5:1,6:0.75,7:0.75}
def load(n):
    rows=list(csv.DictReader(open(D+n+'.out.csv')))
    e1=[r for r in rows if r['ent']=='1']; e2=[r for r in rows if r['ent']=='2']
    prev=float(e2[0]['health']); hit=None
    for r in e2:
        if float(r['health'])<prev: hit=r;break
        prev=float(r['health'])
    a=e1[min(300,len(e1)-1)]; v=hit or e2[300]
    return dict(att=np.array([float(a['ox']),float(a['oy']),float(a['oz'])]),apitch=float(a['pitch']),ayaw=float(a['yaw']),vic=np.array([float(v['ox']),float(v['oy']),float(v['oz'])]),vyaw=float(v['yaw']),vpitch=float(v['pitch']),dmg=(prev-float(hit['health'])) if hit else 0,t=float(v['time']) if 'time' in v else 0)
h0=-10.437
for f in sorted(glob.glob(D+'*.out.csv')):
    n=os.path.basename(f)[:-8]
    swing='swing' in n
    c=load(n)
    vyaw=c['vyaw']; dif=(vyaw-h0+180)%360-180
    gy=h0-180 if dif>120 else (h0+180 if dif<-120 else h0)
    ang_x=-c['vpitch']/3.0
    b0,b1=L.blends(vyaw,gy,ang_x)  # pitch arg is pev->angles.x? blends() multiplies by 3: pass angles.x
    bx=boxes(b0,b1,gy,ang_x)
    # attacker eye: org z in csv is feet+36.03; eye = org + 17 (view ofs) per #365 convention -> use org (entity origin) + (0,0,17)
    eye=c['att']+np.array([0,0,17.0])-c['vic']  # victim-relative; victim entity origin is origin (box frame z=0 at org)
    pr=math.radians(c['apitch']); yw=math.radians(c['ayaw'])
    dv=np.array([math.cos(pr)*math.cos(yw),math.cos(pr)*math.sin(yw),-math.sin(pr)])*(48 if swing else 32)
    r=ray(bx,eye,dv)
    va=math.radians(vyaw); fwd=np.array([math.cos(va),math.sin(va)]); af=np.array([math.cos(yw),math.sin(yw)])
    bs=3 if math.cos(math.radians(ang_x))*float(fwd@af)>0.80 else 1
    pred=(int(15*MULT[r[1]]) if swing else int(round(65*bs*MULT[r[1]]))) if r and r[0]<=1 else 0
    print('%-22s vyaw %6.1f vp %6.1f ap %6.1f dmg %4d | line %s -> pred %3d %s'%(n,vyaw,c['vpitch'],c['apitch'],c['dmg'],('hg%d f%.3f'%(r[1],r[0])) if r and r[0]<=1 else 'miss',pred,'' if pred==c['dmg'] else ('<-- line miss, hull fallback?' if pred==0 else '<-- MISMATCH')))
