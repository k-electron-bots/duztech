import sys,collections,math
sys.path.insert(0,'/tmp/stl')
import analyze as A
tot=collections.Counter()
for log in sys.argv[1:]:
    S=A.load(log);r=A.analyze(S)
    rets=collections.defaultdict(list)
    for l in open(log,errors='ignore'):
        if l.startswith('DUZRET'):
            d=dict(kv.split('=') for kv in l.split()[1:]);rets[int(d['id'])].append((float(d['t']),d['kind'],d['result']))
    for e in r['engaged']:
        lr=e['dist']>=800 and e['disp']<50
        key='longrange' if lr else 'other'
        hit=[x for x in rets[e['bot']] if e['t0']-0.5<=x[0]<=e['t0']+e['dur']+0.5]
        tot[key+'_n']+=1; tot[key+'_dur']+=e['dur']
        if e['dur']>=7: tot[key+'_n7']+=1; tot[key+'_n7_ret']+=bool(hit); tot[key+'_n7_pinned']+=any(h[1]=='pinned' for h in hit)
        if hit: tot[key+'_ret']+=1
        if e['dur']>=10: tot[key+'_n10']+=1; tot[key+'_n10_ret']+=bool(hit)
for k in sorted(tot): print(k,round(tot[k],1))
