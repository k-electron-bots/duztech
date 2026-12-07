import sys,statistics as S
runs=[];st={}
for l in sys.stdin:
    if l.startswith('RUNBREAK'):
        runs+=list(st.values());st={};continue
    if not l.startswith('DUZS'):continue
    f=l.split()
    if len(f)<15:continue
    t=float(f[1]);i=f[2];dead=int(f[7]);nd=float(f[14])
    if nd<0 or dead:
        if i in st: runs.append(st.pop(i))
        continue
    e=(f[10]=='1' or f[11]=='1')
    if e:
        q=st.get(i)
        if q is None: q=st[i]={'t0':t,'nd':{},'last':nd,'tl':t}
        k=int((t-q['t0'])//1)
        if k<=3 and k not in q['nd']: q['nd'][k]=nd
        q['last']=nd;q['tl']=t
    elif i in st: runs.append(st.pop(i))
d=[q['tl']-q['t0'] for q in runs]
print('oracle engagements',len(runs),'dur median %.1f'%S.median(d),'>=5s',sum(x>=5 for x in d))
for k in range(4):
    v=[q['nd'][k] for q in runs if k in q['nd']];print('+%ds n %d median %d <400: %d (%.0f%%)'%(k,len(v),S.median(v),sum(x<400 for x in v),100*sum(x<400 for x in v)/len(v)))
print('end nd median',S.median(q['last'] for q in runs),'end<400 share %.2f'%(sum(q['last']<400 for q in runs)/len(runs)))
far=[q for q in runs if q['nd'].get(0,0)>=1100]
print('starts>=1100',len(far),'share %.2f'%(len(far)/len(runs)))
