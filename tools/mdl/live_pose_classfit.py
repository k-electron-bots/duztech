import sys,re,math,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))+'')
import numpy as np, live_pose as L
p=os.path.expanduser('~/rig/hlds/cstrike/models/player/urban/urban.mdl')
fn,seqname,seqn=sys.argv[1],sys.argv[2],int(sys.argv[3])
S=[];cur=None
for l in open(fn):
    if l.startswith('DUZBONEHDR'):
        m=re.search(r' seq=(\d+) gaitseq=(\d+) .*blend0=(\d+) blend1=(\d+).*org=\(([-\d.]+),([-\d.]+),([-\d.]+)\) ang=\(([-\d.]+)',l)
        cur=dict(seq=int(m[1]),g=int(m[2]),b0=int(m[3]),b1=int(m[4]),org=np.array([float(m[5]),float(m[6]),float(m[7])]),ax=float(m[8]),b={});S.append(cur)
    elif l.startswith('DUZBONE ') and cur is not None:
        q=l.split();cur['b'][int(q[2])]=[float(x) for x in q[3:6]]
S=[s for s in S if s['seq']==seqn and len(s['b'])==53]
seen=set()
for s in S:
    k=(s['b0'],s['b1'],round(s['b'][0][0]),round(s['b'][0][1]))
    if k in seen: continue
    seen.add(k)
    W=np.array([s['b'][i] for i in range(53)])-s['org']+np.array([0,0,36.0])
    best=None
    for gy in np.arange(-180,180,0.125):
        d,b,h,m=L.pose_grid(p,s['b0'],s['b1'],gy,s['ax'],seqname)
        A=np.array([[m[i][r][3] for r in range(3)] for i in range(53)])
        e=np.sqrt(((A-W)**2).sum(1).mean())
        if best is None or e<best[0]: best=(e,gy,np.sqrt(((A-W)**2).sum(1)).max())
    print(s['b0'],s['b1'],'gaitseq',s['g'],'ax',s['ax'],'best rms %.3f yaw %.3f max %.2f'%best)
