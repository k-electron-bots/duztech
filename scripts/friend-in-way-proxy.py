import glob,math,collections,sys,os
EXC=bool(os.environ.get('EXC'))
def groups_oracle():
    for fn in sorted(glob.glob('/home/sandbox/wmain/packages/sim/test/fixtures/oracle/jam-stand/samples-*.txt')):
        snaps=collections.defaultdict(dict)
        for l in open(fn):
            w=l.split()
            if w[0]!='DUZJ':continue
            snaps[float(w[1])][int(w[2])]=(w[3],float(w[4]),float(w[5]),float(w[6]),int(w[8]))
        yield snaps
def groups_sim(fn):
    by=collections.defaultdict(lambda:collections.defaultdict(dict))
    for l in open(fn):
        w=l.split()
        by[int(w[1])][float(w[2])][int(w[3])]=(w[4],float(w[5]),float(w[6]),float(w[7]),int(w[8]))
    for s in by: yield by[s]
def analyse(gen,attidx=True):
    C=collections.Counter();H=collections.defaultdict(collections.Counter)
    for snaps in gen:
        prev={}
        for t in sorted(snaps):
            for i,(team,x,y,z,att) in snaps[t].items():
                p=prev.get(i);prev[i]=(x,y)
                if not(30<=t<=150) or p is None:continue
                if att==1:continue
                if EXC and ((-1200<=x<=-1000 and -900<=y<=-500) or (-2400<=x<=-2200 and -900<=y<=-400)) and z<-20:continue
                C['win']+=1
                dx,dy=x-p[0],y-p[1];mv=math.hypot(dx,dy)
                cls='move' if mv>=4 else 'still'
                C[cls]+=1
                # mates within 100 3D
                best=None
                for j,o in snaps[t].items():
                    if j==i or o[0]!=team:continue
                    tx,ty,tz=o[1]-x,o[2]-y,o[3]-z
                    d=math.sqrt(tx*tx+ty*ty+tz*tz)
                    if d>100:continue
                    if cls=='move':
                        al=(tx*dx+ty*dy)/mv
                        if al<=0:continue
                        px,py=dx/mv*al,dy/mv*al
                        if math.hypot(px-tx,py-ty)>=30:continue
                    if best is None or d<best:best=d
                if best is not None:
                    C[cls+'_blocked']+=1;H[cls][min(int(best//20)*20,80)]+=1
    return C,H
def show(n,C,H):
    w=C['win']
    print(f"{n}: non-attacking windows {w}; moving {C['move']} still {C['still']}")
    for cls in('move','still'):
        b=C[cls+'_blocked'];print(f"  {cls}: friend-in-way proxy {b} = {b/w:.4f} per window ({b/max(C[cls],1):.3f} of {cls}); dist hist {dict(sorted(H[cls].items()))}")
show('oracle',*analyse(groups_oracle()))
for fn in sys.argv[1:]:show(fn,*analyse(groups_sim(fn)))
