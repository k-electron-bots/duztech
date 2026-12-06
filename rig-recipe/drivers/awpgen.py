import sys
def gen(name, rows, events, fwd_windows=(), pos=None):
    out=[]
    ev={r:b for r,b in events}
    for i in range(rows):
        f=100 if any(a<=i<b for a,b in fwd_windows) else 0
        out.append("%d,0,0,%d,0,0,10"%(f,ev.get(i,0)))
    open('/tmp/in-%s.csv'%name,'w').write("\n".join(out)+"\n")
gen('awp1-pb',400,[(300,1)])
gen('awp2-512',400,[(200,2048),(300,1)])
gen('awp3-cycle',500,[(300,1),(445,1),(446,1)])
gen('awp4-reload',600,[(300,1),(305,8192)])
gen('awp5-zoom',420,[(200,2048),(231,2048),(262,2048)],fwd_windows=[(100,150),(300,350)])
gen('awp6-zoomfire',400,[(200,2048),(300,1)])
gen('awp7-zoomreload',600,[(200,2048),(300,1),(305,8192)])
print('gen ok')
