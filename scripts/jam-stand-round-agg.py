import re,json,glob,sys,statistics,math
def load(p):
    R={};RL=[];FK=[];op=0
    for fn in glob.glob(p):
        for l in open(fn):
            m=re.match(r'PJE (\d+) E (\{.*?\}) perN',l)
            if m:R[int(m[1])]=json.loads(m[2])
            m=re.match(r'PJR (\d+) (\{.*\})',l)
            if m:
                d=json.loads(m[2]);RL+=d['rounds'];FK+=d['firstKills'];op+=d['open']
    return R,RL,FK,op
R,RL,FK,op=load(sys.argv[1])
S=lambda k:sum(v[k] for v in R.values());wE,wN=S('wE'),S('wN');W=wE+wN
print(f'seeds {len(R)} windows E {wE} N {wN}')
print(f'stand E {S("standE")}/{wE}={S("standE")/wE:.4f} N {S("standN")}/{wN}={S("standN")/wN:.4f} pooled {(S("standE")+S("standN"))/W:.4f}; jam E {S("jamE")}={S("jamE")/wE:.4f} N {S("jamN")}={S("jamN")/wN:.4f} pooled {(S("jamE")+S("jamN"))/W:.4f}')
print(f'rounds {len(RL)} median {statistics.median(RL):.1f} mean {statistics.mean(RL):.1f} min {min(RL):.1f} max {max(RL):.1f}; first kill median {statistics.median(FK):.1f} (n {len(FK)}); open rounds {op}; E share of windows {wE/W:.3f}')
