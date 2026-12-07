"""Aggregate PJE logs: python3 scripts/jam-stand-agg.py MAIN_LOG_DIR STACK_LOG_DIR (paired per seed, SE of the mean difference)."""
import re,json,glob,sys,math
def load(p):
    R={}
    for fn in glob.glob(p):
        for l in open(fn):
            m=re.match(r'PJE (\d+) E (\{.*?\}) perN',l)
            if m:R[int(m[1])]=json.loads(m[2])
    return R
def rep(n,R):
    S=lambda k:sum(v[k] for v in R.values())
    print(n,len(R))
    for c,(a,b) in {'wasEngaging':('E','N'),'A(attack flag)':('A','B')}.items():
        wa,wb=S('w'+a),S('w'+b);print(' ',c,'windows',wa,wb,'share',round(wa/(wa+wb),3))
        for k,w in(('stand'+a,wa),('stand'+b,wb),('jam'+a,wa),('jam'+b,wb)):print('    ',k,S(k),w,round(S(k)/max(w,1),4))
    W=S('wE')+S('wN');print('  pooled stand',S('standE')+S('standN'),W,round((S('standE')+S('standN'))/W,4),'jam',S('jamE')+S('jamN'),round((S('jamE')+S('jamN'))/W,4))
def paired(Ra,Rb,k):
    d=[(Ra[s][k]-Rb[s][k]) for s in Ra if s in Rb];n=len(d);m=sum(d)/n;sd=math.sqrt(sum((x-m)**2 for x in d)/(n-1));return round(m,2),round(sd/math.sqrt(n),2)
if __name__=='__main__':
    a,b=sys.argv[1],sys.argv[2]
    M=load(a+'/*.txt');S_=load(b+'/*.txt')
    rep('main',M);rep('stack',S_)
    for k in('standE','standN','jamE','jamN','standA','standB','jamA','jamB'):print('paired stack-main per seed',k,paired(S_,M,k))
