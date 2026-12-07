import sys,json,math; sys.path.insert(0,'tools/map')
import bsp_hull as bsp
from collections import Counter
b=bsp.B('/home/sandbox/oracle/aim_duztec.bsp')
def sup2(x,y,zc):
    z=int(zc)+40
    while z>int(zc)-40:
        if b.pc(1,(x,y,z+36))==-2: return True
        z-=4
    return False
def dist_to_drop(x,y,z,dirs,maxd=100,step=4):
    best=None
    for dx,dy in dirs:
        d=0
        while d<=maxd and sup2(x+dx*d,y+dy*d,z): d+=step
        if d<=maxd and (best is None or d<best): best=d
    return best
nav=json.load(open('packages/sim/test/fixtures/oracle/nav-hiding-spots/nav-hiding-spots.json'))['areas_list']
rows=[]
for a in nav:
    lo,hi=a['lo'],a['hi'];zc=(lo[2]+hi[2])/2;best=None
    for t in range(0,5):
        f=t/4
        for (x,y),dr in [((lo[0],lo[1]+(hi[1]-lo[1])*f),(-1,0)),((hi[0],lo[1]+(hi[1]-lo[1])*f),(1,0)),((lo[0]+(hi[0]-lo[0])*f,lo[1]),(0,-1)),((lo[0]+(hi[0]-lo[0])*f,hi[1]),(0,1))]:
            d=dist_to_drop(x,y,zc,[dr])
            if d is not None and (best is None or d<best): best=d
    rows.append({'id':a['id'],'lo':lo,'hi':hi,'min_dist_to_drop':best})
vals=[r['min_dist_to_drop'] for r in rows if r['min_dist_to_drop'] is not None]
print('oracle areas bordering drop <=100u:',len(vals),'min',min(vals),'median',sorted(vals)[len(vals)//2],sorted(Counter(vals).items()))
json.dump(rows,open('/tmp/nav_inset.json','w'))
n=json.loads(json.load(open('packages/sim/src/maps/arena-nav.json'))['packed'])['nodes']
dirs=[(math.cos(math.radians(a)),math.sin(math.radians(a))) for a in range(0,360,45)]
sample=n[::8]; ins=[dist_to_drop(nd[0],nd[1],nd[2],dirs,100,4) for nd in sample]
vs=[v for v in ins if v is not None]
print('sim nodes sampled',len(sample),'within 100 of drop',len(vs),'<44:',sum(1 for v in vs if v<44),'<=20:',sum(1 for v in vs if v<=20))
xb=[nd for nd in n if -2100<=nd[0]<=-1900]; print('sim nodes in x[-2100,-1900]',len(xb),'of',len(n),Counter(round(nd[2]) for nd in xb).most_common(5))
ob=[a for a in nav if a['hi'][0]>=-2100 and a['lo'][0]<=-1900]; print('oracle areas overlapping band',len(ob),'of',len(nav))
print('sim node dist hist',sorted(Counter(vs).items()))
low=[(nd[0],nd[1],nd[2],v) for nd,v in zip(sample,ins) if v is not None and v<=4][:10]
print('sim nodes <=4u from drop (sample)',len([1 for v in vs if v<=4]),low)
