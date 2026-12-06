import csv,sys
r=[x for x in csv.DictReader(open(sys.argv[1])) if x['ent']=='1']
T=int(sys.argv[2])
for i in (T-2,T-1,T,T+1,T+2):
    print(i,{k:r[i][k] for k in ('time','btn','clip','shots','nextattack','nextatk_plr')})
t0=float(r[T]['time']); c0=int(r[T]['clip'])
for i in range(T+1,len(r)):
    if int(r[i]['clip'])<c0 or int(r[i]['clip'])!=c0:
        print('first clip change row',i,'time',r[i]['time'],'elapsed since toggle row time %.4f'%(float(r[i]['time'])-t0),'rows',i-T); break
