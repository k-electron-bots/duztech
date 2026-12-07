import json,glob,statistics as st
def L(pat):
    d={}
    for f in glob.glob(pat):
        for l in open(f):
            p=l.split(' ',2)
            if p[0]=='WG': d[int(p[1])]=json.loads(p[2])
    return d
M=L('/tmp/wgM-*.txt');P=L('/tmp/wgP-*.txt')
ks=sorted(set(M)&set(P));print('seeds',len(ks))
def rate(c,k='wedgeNoFriend'): return c.get(k,0)/max(1,c.get('win',1))
for k in ('wedgeNoFriend','wedgeNoFriendS','wedgeNoFriendO','statFriend','statEngaged'):
    den='win' if not k.endswith(('S','O')) else 'win'+k[-1]
    a=[M[s].get(k,0)/max(1,M[s].get(den,1)) for s in ks];b=[P[s].get(k,0)/max(1,P[s].get(den,1)) for s in ks]
    d=[y-x for x,y in zip(a,b)];se=st.stdev(d)/len(d)**.5
    print('%-15s main %.4f port %.4f d %+.4f se %.4f z %+.2f'%(k,st.mean(a),st.mean(b),st.mean(d),se,st.mean(d)/se if se else 0))
for nm,D in (('main',M),('port',P)):
    t={}
    for s in ks:
        for k,v in D[s].items(): t[k]=t.get(k,0)+v
    print(nm,{k:v for k,v in sorted(t.items()) if k.startswith(('chain','win','stat'))})
