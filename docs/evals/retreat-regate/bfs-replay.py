import json,re,heapq,math
P='/home/sandbox/wbase/packages/sim/test/fixtures/oracle/nav-hiding-spots/'
adj=json.load(open('/tmp/navw/adj.json'));A={a['id']:a for a in adj['areas']}
sp=[l.split(',') for l in open(P+'hiding-spots.csv').read().split('\n')[1:] if l]
spots=[(int(s[0]),int(s[1]),float(s[2]),float(s[3]),float(s[4])) for s in sp]
def ctr(a): lo,hi=a['lo'],a['hi'];return [(lo[i]+hi[i])/2 for i in range(3)]
C={i:ctr(a) for i,a in A.items()}

from collections import deque
def closest2d(a,p):
    lo,hi=a['lo'],a['hi']
    x=min(max(p[0],lo[0]),hi[0]);y=min(max(p[1],lo[1]),hi[1]);return math.hypot(x-p[0],y-p[1])
def reach(start,maxr,pos):
    marked={start};cost={start:0.0};q=deque([start]);out={start}
    while q:
        u=q.popleft()
        for dirl in A[u]['connections']:
            for v in dirl:
                if v not in A or v in marked: continue
                marked.add(v)
                if closest2d(A[v],pos)<maxr:
                    d=cost[u]+math.dist(C[u],C[v]);cost[v]=d
                    if d<=1.5*maxr: q.append(v);out.add(v)
    return out
calls=[]
for l in open(P+'retreat-checks.txt'):
    m=re.search(r'bot=(\d+) pos=([-\d.]+),([-\d.]+),([-\d.]+) area=(\d+) range=(\d+) count=(\d+) cand=(\S*)',l)
    if not m: continue
    cands=[tuple(float(x) for x in c.split(',')) for c in m.group(8).split(';') if c]
    calls.append(dict(pos=[float(m.group(i)) for i in (2,3,4)],area=int(m.group(5)),rng=int(m.group(6)),n=int(m.group(7)),cands=cands))
print('calls',len(calls))
for R in (1000,200):
    cs=[c for c in calls if c['rng']==R]
    inb=0;none_bfs=0;aff=0;fracs=[];sl_none=0;cand_out=0;cand_tot=0;bfs_empty_sl_nonempty=0
    for c in cs:
        ra=reach(c['area'],R,c['pos']) if c['area'] in A else set()
        bfs=[s for s in spots if s[1] in ra]
        sl=[s for s in spots if math.dist((s[2],s[3],s[4]),c['pos'])<=R]
        out=[s for s in sl if s[1] not in ra]
        if not bfs: none_bfs+=1
        if not sl: sl_none+=1
        if sl and not bfs: bfs_empty_sl_nonempty+=1
        if out: aff+=1
        if sl: fracs.append(len(out)/len(sl))
        for cd in c['cands']:
            cand_tot+=1
            if not any(abs(s[2]-cd[0])<.6 and abs(s[3]-cd[1])<.6 and s[1] in ra for s in spots): cand_out+=1
    print('range',R,'calls',len(cs),'SL has spot outside BFS reach:',aff,'(%.0f%%)'%(100*aff/max(1,len(cs))),'| mean share of SL set outside BFS: %.2f'%(sum(fracs)/max(1,len(fracs))),'| BFS reach has no spot (unfiltered):',none_bfs,'| SL none:',sl_none,'| BFS none but SL nonempty:',bfs_empty_sl_nonempty,'| oracle candidates outside my BFS model:',cand_out,'of',cand_tot)
