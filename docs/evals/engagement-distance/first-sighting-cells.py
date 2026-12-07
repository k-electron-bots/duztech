import sys,collections
def cells(rows,name):
    C=collections.Counter(((x//400)*400,(y//400)*400) for x,y in rows);t=len(rows)
    print(name,t,[(k,round(v/t,3)) for k,v in C.most_common(6)])
sim=[tuple(map(float,l.split()[3:5])) for l in open('/tmp/fs-sim.txt')]
cells(sim,'sim first-sighting bot cells (400u)')
prev={};rows=[]
for l in open('/tmp/or-all.txt'):
    if l.startswith('RUNBREAK'):prev={};continue
    if not l.startswith('DUZS'):continue
    f=l.split()
    if len(f)<15 or int(f[7])!=0:continue
    i=f[2];e=(f[10]=='1' or f[11]=='1')
    if e and not prev.get(i):rows.append((float(f[4]),float(f[5])))
    prev[i]=e
cells(rows,'oracle first-sighting bot cells (400u)')
