import re,glob,json,collections,math
def load(n):
    C=collections.Counter();per={}
    for fn in glob.glob(f'/tmp/d9/{n}/*.txt'):
        for l in open(fn):
            m=re.match(r'PJE (\d+) E (\{.*?\}) perN (\{.*?\}) bs',l)
            if not m: continue
            E=json.loads(m[2]);per[int(m[1])]=E
            for k,v in E.items():
                C[k]+=v if k!='maxWait' else 0
            C['maxWait']=max(C['maxWait'],E.get('maxWait',0))
            for k,v in json.loads(m[3]).items(): C['st:'+k]+=v
    return C,per
D={n:load(n) for n in 'mrpb'}
names={'m':'main','r':'#593','p':'port','b':'both'}
print('%-6s %-24s %-24s %-24s'%('', 'stand S | O','jam S | O','non-spawn stand non-polite'))
for n in 'mrpb':
    C=D[n][0]
    f=lambda a,b:f"{C[a]}/{C[b]}={C[a]/max(C[b],1):.4f}"
    print(names[n],'win S/O',C['wS'],C['wO'],'| standS',f('standS','wS'),'standO',f('standO','wO'),'| jamS',f('jamS','wS'),'jamO',f('jamO','wO'),'| politeO',C['politeO'],'politeS',C['politeS'],'| standO-nonpolite %.4f'%((C['standO']-C['politeO'])/C['wO']))
    print('   bins stand(S,O) a',C['staS'],C['staO'],'b',C['stbS'],C['stbO'],'c',C['stcS'],C['stcO'],'| wins a',C['wtaS'],C['wtaO'],'b',C['wtbS'],C['wtbO'],'c',C['wtcS'],C['wtcO'],'| jam a',C['jtaS'],C['jtaO'],'b',C['jtbS'],C['jtbO'],'c',C['jtcS'],C['jtcO'])
    print('   waits',C['nWait'],'repaths',C['nRepath'],'stuck150',C['repathStuck'],'waitAgain',C['repathWaitAgain'],'maxWait',C['maxWait'],'hide same/diff/nomate',C['hideSameSpot'],C['hideDiffSpot'],C['hideMateNoHide'])
def paired(a,b,key,den):
    d=[];
    for s in D[b][1]:
        if s in D[a][1]: d.append(D[a][1][s].get(key,0)-D[b][1][s].get(key,0))
    N=len(d);m=sum(d)/N;sd=math.sqrt(sum((x-m)**2 for x in d)/(N-1));return f'{m:+.2f}/seed {m/(sd/math.sqrt(N)):+.1f}SE'
for a in 'rpb':
    print(names[a],'vs main: standO',paired(a,'m','standO',0),'standS',paired(a,'m','standS',0),'jamO',paired(a,'m','jamO',0))
