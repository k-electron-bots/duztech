import sys, math, collections, statistics, json
# usage: analyze.py LOG  -> JSON-ish report. DUZS: t id team x y z dead hp armor att vis eid nid nd
T0=float(__import__('os').environ.get('T0','30'));T1=float(__import__('os').environ.get('T1','150'))
STALL_R=20.0   # displacement threshold (u) from the stretch anchor
MINDIST=800.0  # long-range standoff: enemy distance over this
def load(p):
    S=collections.defaultdict(list)  # id -> frames
    for l in open(p,errors='ignore'):
        if not l.startswith('DUZS '): continue
        f=l.split()
        if len(f)<15: continue
        t=float(f[1]);i=int(f[2])
        if t<T0 or t>T1: continue
        S[i].append((t,int(f[3]),float(f[4]),float(f[5]),float(f[6]),int(f[7]),int(f[8]),int(f[9]),int(f[10]),int(f[11]),int(f[12]),int(f[13]),float(f[14])))
    return S
# frame: 0 t,1 team,2 x,3 y,4 z,5 dead,6 hp,7 armor,8 att,9 vis,10 eid,11 nid,12 nd
def segments(fr):
    """alive continuous segments (break at death or teleport > 100u per frame)"""
    seg=[];cur=[]
    for k,f in enumerate(fr):
        if f[5]!=0 or f[8]<0:
            if cur: seg.append(cur);cur=[]
            continue
        if cur and (abs(f[2]-cur[-1][2])+abs(f[3]-cur[-1][3])>100 or f[0]-cur[-1][0]>0.05):
            seg.append(cur);cur=[]
        cur.append(f)
    if cur: seg.append(cur)
    return seg
def stretches(seg,pred):
    """maximal runs where pred(frame) holds and position stays within STALL_R of the run anchor"""
    out=[];i=0;n=len(seg)
    while i<n:
        if not pred(seg[i]): i+=1;continue
        a=seg[i];j=i
        while j+1<n and pred(seg[j+1]) and math.hypot(seg[j+1][2]-a[2],seg[j+1][3]-a[3])<STALL_R: j+=1
        out.append((seg[i][0],seg[j][0]-seg[i][0]+0.01,a[2],a[3],a[4],i,j))
        i=j+1
    return out
def analyze(S):
    r={'bots':{}, 'engaged':[], 'alive_time':0.0,'engaged_time':0.0,'engaged_nohit_time':0.0,'stalls_nonengaged':[]}
    hp={i:{} for i in S}  # for hit detection per frame time
    # health lookup by (id,t)
    H={}
    PO={}
    for i,fr in S.items():
        for f in fr: H[(i,round(f[0],2))]=(f[6],f[7]);PO[(i,round(f[0],2))]=(f[2],f[3],f[4])
    for i,fr in S.items():
        best=(0,None);
        for seg in segments(fr):
            r['alive_time']+=seg[-1][0]-seg[0][0]+0.01
            ne=lambda f:(f[8]==0 and f[9]==0)
            for s in stretches(seg,ne):
                r['stalls_nonengaged'].append((i,)+s[:5])
                if s[1]>best[0]: best=(s[1],s[:5])
            # engaged: att or vis (the bot's own CCSBot state)
            eng=lambda f:(f[8]==1 or f[9]==1)
            k=0;n=len(seg)
            while k<n:
                if not eng(seg[k]): k+=1;continue
                j=k
                while j+1<n and eng(seg[j+1]): j+=1
                dur=seg[j][0]-seg[k][0]+0.01
                # hit exchanged: bot or its current enemies lose hp/armor during the stretch
                hit=False;prev=None
                for q in range(k,j+1):
                    f=seg[q]
                    h=(f[6],f[7])
                    if prev and (h[0]<prev[0] or h[1]<prev[1]): hit=True;break
                    prev=h
                if not hit:
                    es=set(f[10] for f in seg[k:j+1] if f[10])
                    for e in es:
                        pv=None
                        for q in range(k,j+1):
                            h=H.get((e,round(seg[q][0],2)))
                            if h is None: continue
                            if pv and (h[0]<pv[0] or h[1]<pv[1]): hit=True;break
                            pv=h
                        if hit:break
                dd=[]
                for f in seg[k:j+1]:
                    if f[10]:
                        po=PO.get((f[10],round(f[0],2)))
                        if po: dd.append(math.dist((f[2],f[3],f[4]),po))
                dist=statistics.median(dd or [0])
                disp=math.hypot(seg[j][2]-seg[k][2],seg[j][3]-seg[k][3])
                r['engaged'].append({'bot':i,'t0':seg[k][0],'dur':dur,'hit':hit,'dist':dist,'disp':disp,'x':seg[k][2],'y':seg[k][3],'z':seg[k][4]})
                r['engaged_time']+=dur
                if not hit: r['engaged_nohit_time']+=dur
                k=j+1
        r['bots'][i]={'team':fr[0][1],'longest_nonengaged_stall_s':round(best[0],2),'at':best[1]}
    return r
if __name__=='__main__':
    S=load(sys.argv[1]);r=analyze(S)
    T=max(f[0] for fr in S.values() for f in fr)
    print('log',sys.argv[1],'players',len(S),'last t',T,'alive bot-time s',round(r['alive_time'],1))
    for i,b in sorted(r['bots'].items()): print(' bot',i,'team',b['team'],'longest non-engaged stall',b['longest_nonengaged_stall_s'],'s at',b['at'])
    st=sorted([b['longest_nonengaged_stall_s'] for b in r['bots'].values()])
    print('non-engaged longest per bot: median',statistics.median(st),'max',st[-1])
    E=r['engaged']
    lr=[e for e in E if e['dist']>=MINDIST and e['disp']<50]
    print('engaged stretches',len(E),'time',round(r['engaged_time'],1),'of alive',round(r['alive_time'],1),'frac',round(r['engaged_time']/max(1,r['alive_time']),3),'nohit time',round(r['engaged_nohit_time'],1),'frac of bot-time',round(r['engaged_nohit_time']/max(1,r['alive_time']),3))
    d=sorted(e['dur'] for e in E)
    if d: print('engaged stretch durations: median',d[len(d)//2],'p90',d[int(len(d)*.9)],'max',d[-1])
    if lr:
        d=sorted(e['dur'] for e in lr);print('long-range (>=%du, moved <50u) engaged stretches'%MINDIST,len(lr),'median',d[len(d)//2],'max',d[-1],'nohit',sum(1 for e in lr if not e['hit']))
        for e in sorted(lr,key=lambda e:-e['dur'])[:5]: print('  ',e)
    print('top non-engaged stalls:')
    for s in sorted(r['stalls_nonengaged'],key=lambda s:-s[2])[:8]: print('  bot',s[0],'t0 %.2f dur %.2f at (%.0f,%.0f,%.0f)'%(s[1],s[2],s[3],s[4],s[5]))
