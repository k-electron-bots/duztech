import sys,re,math,statistics,collections
# usage: retreat.py LOG...  (DUZATK enter / DUZRET / DUZS lines; window 30..150 s)
T0,T1=30.0,150.0
def pct(a,q): a=sorted(a); return a[min(len(a)-1,int(len(a)*q))] if a else None
tot=collections.Counter(); delays=[];pin_in=[];disp={2:[],5:[],10:[]};ret_rows=[];crh=collections.defaultdict(lambda:[0,0])
standoff_ret=[0,0]
for log in sys.argv[1:]:
    pos=collections.defaultdict(list)  # id -> [(t,x,y,dead)]
    enter=collections.defaultdict(list);rets=[];ents=[]
    for l in open(log,errors='ignore'):
        if l.startswith('DUZS '):
            f=l.split()
            if len(f)<15: continue
            t=float(f[1])
            if T0<=t<=T1+12: pos[int(f[2])].append((t,float(f[4]),float(f[5]),int(f[7])))
        elif l.startswith('DUZATK enter'):
            d=dict(kv.split('=') for kv in l.split()[2:])
            t=float(d['t'])
            if T0<=t<=T1: ents.append((t,int(d['id']),d)) 
        elif l.startswith('DUZRET'):
            d=dict(kv.split('=') for kv in l.split()[1:])
            t=float(d['t'])
            if T0<=t<=T1: rets.append((t,int(d['id']),d))
    for t,i,d in ents:
        far=float(d['dist'])>750
        crh[far][0]+=1; crh[far][1]+=int(d['crouchhold'])
        pin_in.append(float(d['pinnedIn']))
        tot['attack_enters']+=1
    lastenter={}
    allev=sorted([(t,0,i,d) for t,i,d in ents]+[(t,1,i,d) for t,i,d in rets])
    for t,k,i,d in allev:
        if k==0: lastenter[i]=(t,float(d['pinnedIn']))
        else:
            tot['retreat_checks_'+d['kind']]+=1
            tot['retreat_result_%s_%s'%(d['kind'],d['result'])]+=1
            if i in lastenter: delays.append((d['kind'],t-lastenter[i][0],lastenter[i][1]))
            if d['result']=='1':
                x,y=float(d['x']),float(d['y'])
                P=pos[i]; row={'t':t,'id':i,'kind':d['kind'],'dist':float(d['dist'])}
                for dt in (2,5,10):
                    q=[p for p in P if abs(p[0]-(t+dt))<0.02]
                    if q and q[0][3]==0:
                        dd=math.hypot(q[0][1]-x,q[0][2]-y); disp[dt].append(dd); row['d%d'%dt]=round(dd)
                ret_rows.append(row)
print('attack enters',tot['attack_enters'])
for far in (True,False):
    n,c=crh[far]; print('crouch-and-hold at enter, enemy dist %s750u: %d of %d = %.3f'%('>' if far else '<=',c,n,c/max(1,n)))
print('pinnedIn (s) at enter: min %.2f median %.2f max %.2f (n=%d)'%(min(pin_in),statistics.median(pin_in),max(pin_in),len(pin_in)))
for k in sorted(tot): 
    if k.startswith('retreat'): print(k,tot[k])
for kind in ('pinned','coward','outnumbered'):
    dl=[d for k,d,p in delays if k==kind]
    if dl: print('retreat check',kind,'delay after attack enter: n=%d median %.2f min %.2f max %.2f'%(len(dl),statistics.median(dl),min(dl),max(dl)))
pd=[(d,p) for k,d,p in delays if k=='pinned']
if pd: print('pinned: delay minus pinnedIn at enter: median %.2f min %.2f max %.2f (0 = fires exactly at the timestamp, >0 = retreat timer blocked it)'%(statistics.median([d-p for d,p in pd]),min(d-p for d,p in pd),max(d-p for d,p in pd)))
print('successful retreats (TryToRetreat true):',len(ret_rows))
for dt in (2,5,10):
    a=disp[dt]
    if a: print(' displacement %ds after: n=%d median %.0f p10 %.0f p90 %.0f u, moved >=100u: %.2f, under 20u: %.2f'%(dt,len(a),statistics.median(a),pct(a,.1),pct(a,.9),sum(1 for x in a if x>=100)/len(a),sum(1 for x in a if x<20)/len(a)))
for r in ret_rows[:8]: print('  ',r)
