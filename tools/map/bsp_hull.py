import struct,re
class B:
    def __init__(s,fn):
        d=open(fn,'rb').read(); s.d=d
        v,=struct.unpack_from('<i',d,0); s.ver=v
        s.L=[struct.unpack_from('<ii',d,4+8*i) for i in range(15)]
        def lump(i,fmt):
            o,l=s.L[i]; sz=struct.calcsize(fmt); return [struct.unpack_from(fmt,d,o+k*sz) for k in range(l//sz)]
        s.planes=lump(1,'<ffffi'); s.clip=lump(9,'<ihh'); s.models=lump(14,'<9f4iiii')
        o,l=s.L[0]; s.ents=d[o:o+l].decode('latin1').rstrip('\0')
    def pc(s,hull,p,model=0):
        n=s.models[model][9+hull]  # headnode[hull]
        while n>=0:
            pl=s.planes[s.clip[n][0]]; dist=pl[0]*p[0]+pl[1]*p[1]+pl[2]*p[2]-pl[3]
            n=s.clip[n][1] if dist>=0 else s.clip[n][2]
        return n  # -1 empty, -2 solid
