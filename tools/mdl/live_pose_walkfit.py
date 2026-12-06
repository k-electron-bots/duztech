import sys,math,os,re; sys.path.insert(0,'/tmp/d/tools/mdl')
import numpy as np, live_pose as L
from scipy.optimize import minimize_scalar
p=os.path.expanduser('~/rig/hlds/cstrike/models/player/urban/urban.mdl')
d,bones,hbs,seqs=L.H.load(p)
nb=len(bones)
aim=next(s for s in seqs if s['label']=='ref_aim_onehanded')
cells=[L.local(d,bones,aim['animindex']+c*nb*12,aim['numframes'],0) for c in range(9)]
def gait_local(seq,frame):
    sd=seqs[seq]; nf=sd['numframes']; f0=int(frame)%nf; f1=(f0+1)%nf; w=frame-int(frame)
    a=L.local(d,bones,sd['animindex'],nf,f0); 
    if w<1e-6 or nf==1: return a
    b=L.local(d,bones,sd['animindex'],nf,f1); return L.blend(a,b,w)
def pose(b0,b1,gseq,gframe,yaw,mp=0.0):
    col=2.0*b0/255; row=2.0*b1/255; c0=min(int(col),1); wc=col-c0; r0=min(int(row),1); wr=row-r0
    top=L.blend(cells[3*r0+c0],cells[3*r0+c0+1],wc); bot=L.blend(cells[3*(r0+1)+c0],cells[3*(r0+1)+c0+1],wc)
    al=L.blend(top,bot,wr) if wr>1e-9 else top
    gl=gait_local(gseq,gframe); loc=[];copy=1
    for i,b in enumerate(bones):
        if b['name']=='Bip01 Spine':copy=0
        elif b['parent']>=0 and bones[b['parent']]['name']=='Bip01 Pelvis':copy=1
        loc.append(gl[i] if copy else al[i])
    mats=[]
    for b,(pos,ang) in zip(bones,loc):
        m=L.H.quat_mat(L.H.angle_quat(ang[1],ang[0],ang[2]));m[0][3],m[1][3],m[2][3]=pos
        if b['parent']>=0:m=L.H.concat(mats[b['parent']],m)
        mats.append(m)
    return np.array([[x[0][3],x[1][3],x[2][3]] for x in mats[:53]])
S=[];cur=None
for l in open(sys.argv[1]):
    if l.startswith('DUZBONEHDR1'):
        kv=dict(re.findall(r'(\w+)=(\([^)]*\)|\S+)',l)); cur={'kv':kv,'b':{}};S.append(cur)
    elif l.startswith('DUZBONE1 '):
        q=l.split(); cur['b'][int(q[2])]=tuple(map(float,q[3:6]))
S=[s for s in S if len(s['b'])==53]
step=max(1,len(S)//int(sys.argv[2]) )
for s in S[::step]:
    kv=s['kv']; org=np.array(list(map(float,kv['org'].strip('()').split(','))))
    Lv=np.array([np.array(s['b'][i])-org for i in range(53)])
    b0,b1,gs,gf,gy=int(kv['blend0']),int(kv['blend1']),int(kv['gaitseq']),float(kv['gaitframe']),float(kv['gaityaw'])
    A0=pose(b0,b1,gs,gf,0)
    def ev(y):
        c,sn=math.cos(math.radians(y)),math.sin(math.radians(y)); R=np.array([[c,-sn,0],[sn,c,0],[0,0,1]]); X=A0@R.T; t=(Lv-X).mean(0)*np.array([1,1,0]); return float(np.sqrt((((X+t)-Lv)**2).sum(1).mean()))
    pred=gy%360
    r=min((minimize_scalar(ev,bounds=(y0-25,y0+25),method='bounded') for y0 in range(-180,181,30)),key=lambda r:r.fun)
    print('t',kv['t'],'gseq',gs,'gframe',round(gf,2),'b0',b0,'vel',kv['vel'],'gaityaw',round(gy,2),'fit yaw',round(r.x%360,2),'rms',round(r.fun,3),'rms@gaityaw',round(ev(gy),3))
