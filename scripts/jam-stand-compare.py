import re,json,glob,sys,math
from collections import Counter
def load(p):
    R={};T={}
    for fn in glob.glob(p):
        for l in open(fn):
            m=re.match(r'PJE (\d+) E (\{.*?\}) perN (\{.*?\}) bs',l)
            if m:R[int(m[1])]=json.loads(m[2]);T[int(m[1])]=json.loads(m[3])
    return R,T
def paired(Ra,Rb,k):
    d=[(Ra[s][k]-Rb[s][k]) for s in Ra if s in Rb];n=len(d);m=sum(d)/n;sd=math.sqrt(sum((x-m)**2 for x in d)/(n-1));return m,sd/math.sqrt(n)
def rep(n,R,T):
    S=lambda k:sum(v[k] for v in R.values())
    wE,wN=S('wE'),S('wN');W=wE+wN
    C=Counter()
    for t in T.values():
        for k,v in t.items():C[k.split(':')[0][1:]+':'+k.split(':')[1]]+=v
    sh=sum(v for k,v in C.items() if k=='stand:hide');st=sum(v for k,v in C.items() if k.startswith('stand:'))
    jh=C['jam:hide'];jt=sum(v for k,v in C.items() if k.startswith('jam:'))
    print(f'{n}: seeds {len(R)} windows E {wE} N {wN}')
    print(f'  standE {S("standE")}/{wE}={S("standE")/wE:.4f} standN {S("standN")}/{wN}={S("standN")/wN:.4f} pooled {(S("standE")+S("standN"))}/{W}={(S("standE")+S("standN"))/W:.4f}')
    print(f'  jamE {S("jamE")}/{wE}={S("jamE")/wE:.4f} jamN {S("jamN")}/{wN}={S("jamN")/wN:.4f} pooled {(S("jamE")+S("jamN"))}/{W}={(S("jamE")+S("jamN"))/W:.4f}')
    print(f'  hide share stand {sh}/{st}={sh/max(st,1):.3f} jam {jh}/{jt}={jh/max(jt,1):.3f}; states {dict(sorted(C.items()))}')
M=load('docs/evals/jam-stand-120-seeds-33a2053/main/*.txt');A=load('docs/evals/jam-stand-120-seeds-33a2053/593/*.txt');B=load('docs/evals/jam-stand-120-seeds-33a2053/595/*.txt')
rep('main 33a2053',*M);rep('#593 alone',*A);rep('#595 stack',*B)
for nm,X in(('593 vs main',A),('595 vs main',B),('595 vs 593',None)):
    print(nm)
    for k in('standE','standN','jamE','jamN'):
        a,b=(A[0],M[0]) if nm=='593 vs main' else (B[0],M[0]) if nm=='595 vs main' else (B[0],A[0])
        m,se=paired(a,b,k);print(f'   {k} {m:+.2f} SE {se:.2f} ({m/se:+.1f} SE)')
