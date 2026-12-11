"""Offline parser oracle for a small synthetic syscall export, not a strace decoder.
Unknown syscalls or records reject. No process, filesystem writes or live audit entry point.
"""
import json
from pathlib import PurePosixPath
from peer import require


def parse(raw, roots, expected_exec, aliases):
    """roots: pid -> inherited explicit FD map; expected_exec: pid -> exact exe."""
    tables={pid:dict(fds) for pid,fds in roots.items()}
    live=set(tables); executed=set(); changes=[]; last=0
    require(all(isinstance(k,str) and k.startswith('/') and isinstance(v,str) and v.startswith('/') for k,v in aliases.items()), 'alias map')

    def canonical(path):
        p=PurePosixPath(path)
        require(p.is_absolute() and '..' not in p.parts and str(p)==path and not path.startswith('//'), 'unresolved path')
        for a in sorted(aliases,key=len,reverse=True):
            if path==a or path.startswith(a+'/'):
                return aliases[a]+path[len(a):]
        return path

    def path_at(pid, fd, path):
        require(isinstance(path,str) and path, 'missing path')
        if path.startswith('/'):
            return canonical(path)
        require(fd in tables[pid] and tables[pid][fd][0]=='dir', 'unresolved dirfd')
        return canonical(tables[pid][fd][1]+'/'+path)

    def mutation(pid, op, *paths):
        changes.append({'pid':pid,'op':op,'paths':list(paths)})

    def fields(row, keys):
        require(set(row)=={'seq','pid','call'}|set(keys.split()), 'extra or missing trace fields')

    for line in raw.splitlines():
        row=json.loads(line); require(type(row.get('seq')) is int and row['seq']==last+1, 'lost trace record'); last=row['seq']
        pid=row.get('pid'); call=row.get('call'); require(pid in live,'unexpected child or post-exit record')
        f=tables[pid]
        if call=='clone-copy':
            fields(row,'child'); child=row['child']; require(child not in tables and child in expected_exec,'unexpected child'); tables[child]=dict(f); live.add(child)
        elif call=='exec':
            fields(row,'exe'); require(pid not in executed and expected_exec.get(pid)==row['exe'],'unexpected exec'); executed.add(pid)
        elif call=='exit':
            fields(row,'status'); require(type(row['status']) is int and pid in executed,'exit without exec'); live.remove(pid)
        else:
            require(pid in executed,'missing exec')
            if call=='openat':
                fields(row,'dirfd path result kind access')
                fd=row['result']; kind=row['kind']; access=row['access']
                require(type(fd) is int and fd>=0 and fd not in f and kind in ('dir','file') and access in ('read','write','create'),'unresolved open')
                path=path_at(pid,row['dirfd'],row['path']); f[fd]=(kind,path,access)
                if access!='read': mutation(pid,'create' if access=='create' else 'open-write',path)
            elif call=='write':
                fields(row,'fd written'); fd=row['fd']; n=row['written']; require(type(n) is int and n>=0 and fd in f and f[fd][0]=='file' and f[fd][2] in ('write','create'),'unresolved write fd')
                if n: mutation(pid,'write',f[fd][1])
            elif call=='renameat':
                fields(row,'oldfd old newfd new'); old=path_at(pid,row['oldfd'],row['old']); new=path_at(pid,row['newfd'],row['new']); mutation(pid,'rename',old,new)
                require(not any(entry[1]==old or entry[1].startswith(old+'/') or entry[1]==new or entry[1].startswith(new+'/') for fs in tables.values() for entry in fs.values()),'rename with open alias unmodeled')
            elif call=='unlinkat':
                fields(row,'dirfd path'); path=path_at(pid,row['dirfd'],row['path']); mutation(pid,'unlink',path)
                require(not any(entry[1]==path for fs in tables.values() for entry in fs.values()),'unlinked open fd unmodeled')
            elif call=='close':
                fields(row,'fd'); require(row['fd'] in f,'unresolved close'); del f[row['fd']]
            else:
                raise ValueError('unsupported syscall, trace loss, shared FD or mmap')
    require(last>0 and not live and executed==set(expected_exec), 'incomplete process tree')
    return changes
