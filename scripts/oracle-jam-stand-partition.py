#!/usr/bin/env python3
"""Oracle stand/jam rates partitioned into spawn rooms (S) and elsewhere (O), from the raw oracle DUZJ samples only (no sim output).
Same windows as docs/oracle-jam-stand.md: one sample per living bot per 2 s, t=30..150, moved <4u since the previous sample.
Spawn rooms: z<-20 inside the two boxes the sim sampler uses (x -1200..-1000, y -900..-500; x -2400..-2200, y -900..-400).
usage: python3 scripts/oracle-jam-stand-partition.py packages/sim/test/fixtures/oracle/jam-stand/samples-*.txt"""
import sys, math, collections
def sp(x,y,z): return z<-20 and ((-1200<x<-1000 and -900<y<-500) or (-2400<x<-2200 and -900<y<-400))
runs=[]
for p in sys.argv[1:]:
    R=collections.Counter(); last={}
    for l in open(p,errors='ignore'):
        if not l.startswith('DUZJ '): continue
        f=l.split(); t=float(f[1]); i=int(f[2]); x,y,z=float(f[4]),float(f[5]),float(f[6]); fw=float(f[7]); na=int(f[11]); nm=int(f[12])
        prev=last.get(i); last[i]=(x,y)
        if not (30<=t<=150): continue
        s='S' if sp(x,y,z) else 'O'; b='a' if t<60 else 'b' if t<100 else 'c'
        R['w'+s]+=1; R['w'+s+b]+=1
        if prev is None or math.hypot(x-prev[0],y-prev[1])>=4: continue
        # windows above count samples; the pooled doc counts bot-seconds/2 the same way
        if nm==1: R['stand'+s]+=1; R['stand'+s+b]+=1
        if fw>0 and na==1: R['jam'+s]+=1
    runs.append(R)
T=sum(runs,collections.Counter())
def rate(k,w):
    # per-run rates for SE
    rs=[r[k]/r[w] for r in runs if r[w]>0]
    m=sum(rs)/len(rs); se=math.sqrt(sum((x-m)**2 for x in rs)/(len(rs)-1)/len(rs)) if len(rs)>1 else float('nan')
    return f"{T[k]}/{T[w]}={T[k]/max(T[w],1):.4f} (mean-of-runs {m:.4f}, SE {se:.4f}, runs {len(rs)})"
for s in 'SO':
    print('stand',s,rate('stand'+s,'w'+s)); print('jam  ',s,rate('jam'+s,'w'+s))
for b,n in (('a','t30-60'),('b','t60-100'),('c','t100-150')):
    for s in 'SO': print('stand',s,n,rate('stand'+s+b,'w'+s+b))
