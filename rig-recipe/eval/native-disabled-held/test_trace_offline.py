import json
from pathlib import Path
import runpy
import unittest

parse=runpy.run_path(str(Path(__file__).with_name('trace-fixture.py')))['parse']
ROOTS={10:{3:('dir','/alias','read'),4:('file','/control/parent.log','write')}}
EXEC={10:'/fixtures/engine',11:'/fixtures/helper'}
ALIASES={'/alias':'/control'}
GOOD=[
    (10,'exec',{'exe':EXEC[10]}),
    (10,'clone-copy',{'child':11}),
    (11,'exec',{'exe':EXEC[11]}),
    (11,'write',{'fd':4,'written':1}),
    (11,'openat',{'dirfd':3,'path':'transient','result':5,'kind':'file','access':'create'}),
    (11,'write',{'fd':5,'written':12}),
    (11,'close',{'fd':5}),
    (11,'renameat',{'oldfd':3,'old':'transient','newfd':3,'new':'renamed.ok'}),
    (11,'unlinkat',{'dirfd':3,'path':'renamed.ok'}),
    (11,'exit',{'status':0}),
    (10,'exit',{'status':0}),
]

def raw(rows):
    return ''.join(json.dumps(dict(seq=i,pid=pid,call=call,**body))+'\n' for i,(pid,call,body) in enumerate(rows,1))

class TraceTests(unittest.TestCase):
    def test_inherited_fd_dirfd_alias_and_transient(self):
        self.assertEqual(parse(raw(GOOD),ROOTS,EXEC,ALIASES),[
            dict(pid=11,op='write',paths=['/control/parent.log']),
            dict(pid=11,op='create',paths=['/control/transient']),
            dict(pid=11,op='write',paths=['/control/transient']),
            dict(pid=11,op='rename',paths=['/control/transient','/control/renamed.ok']),
            dict(pid=11,op='unlink',paths=['/control/renamed.ok']),
        ])
    def test_loss_and_unexpected_process(self):
        samples=[('loss',raw(GOOD).replace('"seq": 4,','"seq": 40,')),('incomplete',raw(GOOD[:-1])),
                 ('unexpected child',raw(GOOD).replace('"child": 11','"child": 12')),('unexpected exec',raw(GOOD).replace(EXEC[11],'/unknown')),('unexpected child',raw(GOOD).replace('"pid": 11','"pid": 12'))]
        for error,x in samples:
            with self.subTest(error=error), self.assertRaisesRegex(ValueError,error if error!='loss' else 'lost trace'): parse(x,ROOTS,EXEC,ALIASES)
    def test_unsupported_resolution(self):
        for source, replacement, error in [
            ('"fd": 4','"fd": 99','write fd'),('"dirfd": 3','"dirfd": 99','dirfd'),
            ('"path": "transient"','"path": "../escape"','unresolved path'),
            ('"call": "write"','"call": "mmap"','unsupported'),
            ('"call": "clone-copy"','"call": "clone-shared"','unsupported'),
        ]:
            with self.subTest(error=error), self.assertRaisesRegex(ValueError,error): parse(raw(GOOD).replace(source,replacement,1),ROOTS,EXEC,ALIASES)
        with self.assertRaisesRegex(ValueError,'open alias'):parse(raw(GOOD[:6]+GOOD[7:]),ROOTS,EXEC,ALIASES)

if __name__=='__main__':unittest.main(verbosity=2)
