import struct, math

def load(path):
    d=open(path,'rb').read()
    numbones,boneindex=struct.unpack_from('<ii',d,140)
    numhb,hbindex=struct.unpack_from('<ii',d,156)
    numseq,seqindex=struct.unpack_from('<ii',d,164)
    bones=[]
    for i in range(numbones):
        o=boneindex+i*112
        nm=d[o:o+32].split(b'\0')[0].decode()
        parent,=struct.unpack_from('<i',d,o+32)
        val=struct.unpack_from('<6f',d,o+64)
        scale=struct.unpack_from('<6f',d,o+88)
        bones.append(dict(name=nm,parent=parent,value=list(val),scale=list(scale)))
    hbs=[]
    for i in range(numhb):
        o=hbindex+i*32
        bone,group=struct.unpack_from('<ii',d,o)
        bbmin=struct.unpack_from('<3f',d,o+8); bbmax=struct.unpack_from('<3f',d,o+20)
        hbs.append(dict(bone=bone,group=group,bbmin=list(bbmin),bbmax=list(bbmax)))
    seqs=[]
    for i in range(numseq):
        o=seqindex+i*176
        label=d[o:o+32].split(b'\0')[0].decode()
        fps,=struct.unpack_from('<f',d,o+32)
        numframes,=struct.unpack_from('<i',d,o+56)
        animindex,=struct.unpack_from('<i',d,o+124)
        seqs.append(dict(label=label,fps=fps,numframes=numframes,animindex=animindex))
    return d,bones,hbs,seqs

def rle_streams(d,animindex,boneidx):
    o=animindex+boneidx*12
    offs=struct.unpack_from('<6H',d,o)
    out=[]
    for ax in range(6):
        if offs[ax]==0:
            out.append(None); continue
        p=o+offs[ax]
        chunks=[]
        while True:
            valid,total=struct.unpack_from('<BB',d,p); p+=2
            vals=struct.unpack_from('<%db'%valid,d,p); p+=valid
            chunks.append((valid,total,list(vals)))
            # stream ends when chunks cover the sequence; caller bounds frames
            if total==0: break
            # heuristics: stop when p runs past data is caller's job; we bound by frame count later
            if len(chunks)>10000: raise RuntimeError('runaway')
            # HL streams have no terminator; we must know numframes to stop. Break when sum(total)>=numframes.
            # handled by caller passing numframes
            break_ = False
            # do it inline:
            # (we cannot know here; see streams_for)
            break
        out.append(chunks)
    return out

def streams_for(d,animindex,boneidx,numframes):
    o=animindex+boneidx*12
    offs=struct.unpack_from('<6H',d,o)
    out=[]
    for ax in range(6):
        if offs[ax]==0:
            out.append(None); continue
        p=o+offs[ax]
        chunks=[]; acc=0
        while acc<numframes:
            valid,total=struct.unpack_from('<BB',d,p); p+=2
            vals=struct.unpack_from('<%db'%valid,d,p); p+=valid
            chunks.append((valid,total,list(vals))); acc+=total
        out.append(chunks)
    return out

def animval(chunks,frame):
    acc=0
    for valid,total,vals in chunks:
        if total<=0: continue
        if frame < acc+total:
            if valid<=0: return 0
            return vals[min(frame-acc,valid-1)]
        acc+=total
    return 0

def angle_quat(p,r,y):  # HL AngleQuaternion: angles[0]=roll-ish x, [1]=pitch y? [2]=yaw; HL: sy from angles[2]
    # HL mathlib: angle=angles[2]*0.5 -> sy; angles[1]*0.5 -> sp; angles[0]*0.5 -> sr
    sy=math.sin(y*0.5); cy=math.cos(y*0.5)
    sp=math.sin(p*0.5); cp=math.cos(p*0.5)
    sr=math.sin(r*0.5); cr=math.cos(r*0.5)
    x=sr*cp*cy-cr*sp*sy
    yy=sr*cp*sy+cr*sp*cy
    z=cr*cp*sy-sr*sp*cy
    w=cr*cp*cy+sr*sp*sy
    return x,yy,z,w

def quat_mat(q):
    x,y,z,w=q
    return [
        [1-2*(y*y+z*z), 2*(x*y-z*w),   2*(x*z+y*w),   0.0],
        [2*(x*y+z*w),   1-2*(x*x+z*z), 2*(y*z-x*w),   0.0],
        [2*(x*z-y*w),   2*(y*z+x*w),   1-2*(x*x+y*y), 0.0],
    ]

def concat(a,b):
    out=[[0.0]*4 for _ in range(3)]
    for i in range(3):
        for j in range(3):
            out[i][j]=a[i][0]*b[0][j]+a[i][1]*b[1][j]+a[i][2]*b[2][j]
        out[i][3]=a[i][0]*b[0][3]+a[i][1]*b[1][3]+a[i][2]*b[2][3]+a[i][3]
    return out

def bone_matrices(d,bones,seq,frame):
    nf=seq['numframes']
    mats=[]
    for i,b in enumerate(bones):
        st=streams_for(d,seq['animindex'],i,nf)
        pos=list(b['value'][:3]); ang=list(b['value'][3:])
        for ax in range(6):
            if st[ax] is not None:
                v=animval(st[ax],frame)
                if ax<3: pos[ax]=b['value'][ax]+v*b['scale'][ax]
                else: ang[ax-3]=b['value'][ax]+v*b['scale'][ax]
        m=quat_mat(angle_quat(ang[1],ang[0],ang[2]))  # HL: sp<-angles[1], sr<-angles[0], sy<-angles[2]
        m[0][3],m[1][3],m[2][3]=pos
        if b['parent']>=0:
            m=concat(mats[b['parent']],m)
        mats.append(m)
    return mats

def xform(m,p):
    return (m[0][0]*p[0]+m[0][1]*p[1]+m[0][2]*p[2]+m[0][3],
            m[1][0]*p[0]+m[1][1]*p[1]+m[1][2]*p[2]+m[1][3],
            m[2][0]*p[0]+m[2][1]*p[1]+m[2][2]*p[2]+m[2][3])

def hb_corners(h):
    mn,mx=h['bbmin'],h['bbmax']
    return [(x,y,z) for x in (mn[0],mx[0]) for y in (mn[1],mx[1]) for z in (mn[2],mx[2])]

def block_size(d,animindex,numbones,numframes):
    end=0
    for i in range(numbones):
        o=animindex+i*12
        offs=struct.unpack_from('<6H',d,o)
        for ax in range(6):
            if offs[ax]==0: continue
            p=o+offs[ax]; acc=0
            while acc<numframes:
                valid,total=struct.unpack_from('<BB',d,p); p+=2
                p+=valid; acc+=total
            end=max(end,p)
    return end-animindex

def bone_matrices_blend(d,bones,seq,frame,sub):
    nf=seq['numframes']
    bs=block_size(d,seq['animindex'],len(bones),nf)
    base=seq['animindex']+sub*bs
    mats=[]
    for i,b in enumerate(bones):
        st=streams_for(d,base,i,nf)
        pos=list(b['value'][:3]); ang=list(b['value'][3:])
        for ax in range(6):
            if st[ax] is not None:
                v=animval(st[ax],frame)
                if ax<3: pos[ax]=b['value'][ax]+v*b['scale'][ax]
                else: ang[ax-3]=b['value'][ax]+v*b['scale'][ax]
        m=quat_mat(angle_quat(ang[1],ang[0],ang[2]))
        m[0][3],m[1][3],m[2][3]=pos
        if b['parent']>=0:
            m=concat(mats[b['parent']],m)
        mats.append(m)
    return mats
