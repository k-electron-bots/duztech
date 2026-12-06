import sys,re,math,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import numpy as np, live_pose as L
p=os.path.expanduser('~/rig/hlds/cstrike/models/player/urban/urban.mdl')
fn,seqname,seqn=sys.argv[1],sys.argv[2],int(sys.argv[3])
S=[];cur=None
for l in open(fn):
    if l.startswith('DUZBONEHDR'):
        m=re.search(r' seq=(\d+) gaitseq=(\d+) .*blend0=(\d+) blend1=(\d+).*org=\(([-\d.]+),([-\d.]+),([-\d.]+)\) ang=\(([-\d.]+)',l)
        cur=dict(seq=int(m[1]),g=int(m[2]),b0=int(m[3]),b1=int(m[4]),fr=float(re.search(r' frame=([\d.]+)',l)[1]),org=np.array([float(m[5]),float(m[6]),float(m[7])]),ax=float(m[8]),b={});S.append(cur)
    elif l.startswith('DUZBONE ') and cur is not None:
        q=l.split();cur['b'][int(q[2])]=[float(x) for x in q[3:6]]
S=[s for s in S if s['seq']==seqn and len(s['b'])==53]
seen=set()
for s in S:
    k=(s['b0'],s['b1'],round(s['b'][0][0]),round(s['b'][0][1]))
    if k in seen and not os.environ.get('ALL'): continue
    if os.environ.get('ALL') and len(seen)>40: break
    seen.add(k)
    W=np.array([s['b'][i] for i in range(53)])-s['org']+np.array([0,0,36.0])
    d,b,h,m=L.pose_grid(p,s['b0'],s['b1'],0.0,s['ax'],seqname,False,s['fr'] if os.environ.get('FR') else 0.0,os.environ.get('INTERP','1')=='1',s['g'])
    A=np.array([[m[i][r][3] for r in range(3)] for i in range(53)])
    best=None
    for gy in np.arange(-180,180,0.125):
        c,sn=math.cos(math.radians(gy)),math.sin(math.radians(gy))
        B=A.copy(); B[:,0]=c*A[:,0]-sn*A[:,1]; B[:,1]=sn*A[:,0]+c*A[:,1]
        e=np.sqrt(((B-W)**2).sum(1).mean())
        if best is None or e<best[0]: best=(e,gy,np.sqrt(((B-W)**2).sum(1)).max())
    print(s['b0'],s['b1'],'gaitseq',s['g'],'ax',s['ax'],'best rms %.3f yaw %.3f max %.2f'%best)
