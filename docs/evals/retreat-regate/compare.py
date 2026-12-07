import json,glob
def L(tag):
    d={}
    for f in glob.glob(f'/tmp/h-{tag}-*.jsonl'):
        for l in open(f):
            if '"stats"' in l:
                j=json.loads(l);d[j['seed']]=j
    return d
M=L('main');R=L('ret')
ks=sorted(set(M)&set(R));print('paired',len(ks))
def f(j): return 'tail %6d rd %2d ret %d'%(j['openTail'],j['rounds'],sum(1 for e in j['endState'] if e.get('retreating')))
for s in ks: print(s,'main',f(M[s]),'| ret',f(R[s]))
for nm,D in (('main',M),('ret',R)):
    print(nm,'open>30000:',sum(1 for s in ks if D[s]['openTail']>30000),'of',len(ks),'median round',sorted(sum(D[s]['roundTicks'])/max(1,len(D[s]['roundTicks'])) for s in ks)[len(ks)//2])
