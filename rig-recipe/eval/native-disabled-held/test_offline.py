from copy import deepcopy
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import unittest

from audit import verdict
from launcher import proposal, A, B, REQUIRED_GATES
from peer import serve

P = Path(__file__).parent
WIRE = (P/'first-batch.wire').read_bytes()

def snapshot(t):
    return f'S {t} 0 {t} 0 0\n'.encode() + b''.join(f'P {i} {i} 1'.encode() + b' 0'*23+b'\n' for i in (1,2))+b'V 1 0 0\nV 2 0 0\n'

VALID = b'H 2 4 2\n'+snapshot(0)+b''.join(f'T {t}\n'.encode()+b''.join(f'F {i} {i} 1'.encode()+b' 0'*16+b'\n' for i in (1,2)) for t in range(5))+snapshot(5)+b'Q 5 peer-stop\n'

class Offline(unittest.TestCase):
    def test_peer_valid_and_pinned(self):
        self.assertEqual(sha256(WIRE).hexdigest(),'5da4f6c4419cf72744ade13bedf464d82ec25b60c04412d83e9c1b448785157d')
        actual=[]; raw=[]; requested=[]; completed=[]
        serve(BytesIO(VALID).readline,lambda x: actual.append(x) or len(x),raw.append,requested.append,completed.append,WIRE)
        self.assertEqual(completed,[len(WIRE),5]); self.assertEqual(actual,requested); self.assertEqual(actual,[WIRE,b'STOP\n']); self.assertEqual(b''.join(raw),VALID)

    def test_peer_rejects_early_wrong_s5_and_send_once(self):
        for pattern,replacement,expected in [(b'H 2 4 2',b'H 2 3 2',[]),(b'S 5 0 5 0 0',b'S 5 1 0 0 0',[WIRE]),(b'S 5 0 5 0 0',b'S 5 0 5 1 0',[WIRE]),(b'T 4',b'T 5',[WIRE]),(b'P 2 2 1',b'P 2 1 1',[])]:
            actual=[]
            with self.assertRaises(ValueError): serve(BytesIO(VALID.replace(pattern,replacement,1)).readline,lambda x: actual.append(x) or len(x),lambda _:None,lambda _:None,lambda _:None,WIRE)
            self.assertEqual(actual,expected)

    def test_peer_terminal_eof_and_wire(self):
        for data,wire in [(VALID[:-1],WIRE),(VALID+b'X\n',WIRE),(VALID.replace(b'peer-stop',b'round-complete'),WIRE),(VALID,WIRE+b'X')]:
            with self.assertRaises(ValueError): serve(BytesIO(data).readline,len,lambda _:None,lambda _:None,lambda _:None,wire)

    def test_peer_short_send_and_timeout_are_not_eof(self):
        attempted=[]; completed=[]
        with self.assertRaisesRegex(ValueError,'short'):
            serve(BytesIO(VALID).readline,lambda x:len(x)-1,lambda _:None,attempted.append,completed.append,WIRE)
        self.assertEqual(attempted,[WIRE]); self.assertEqual(completed,[])
        data=BytesIO(VALID)
        def times_out(n):
            chunk=data.readline(n)
            if not chunk: raise TimeoutError('not a remote EOF')
            return chunk
        with self.assertRaises(TimeoutError):
            serve(times_out,len,lambda _:None,lambda _:None,lambda _:None,WIRE)
        with self.assertRaises(ValueError):
            serve(BytesIO(VALID.replace(snapshot(5),b'')).readline,len,lambda _:None,lambda _:None,lambda _:None,WIRE)

    def test_launch_fail_closed(self):
        gates = dict.fromkeys(REQUIRED_GATES, True)
        a = proposal('A',A,gates)
        self.assertNotIn('quit',bytes.fromhex(a['stdinBytesHex']).decode())
        aliases={'DUZ_SETUP_OBSERVER_FILE','DUZ_SETUP_OBSERVER_ATTEMPT','DUZ_EVAL_SMOKE','DUZ_EVAL_TERRAIN','DUZ_DUEL','DUZ_IN'}
        self.assertFalse(aliases & a['execEnv'].keys())
        for role,dll,g in [('B',B,gates),('A',B,gates),('A',A,{})]:
            with self.assertRaises(ValueError): proposal(role,dll,g)

    def test_no_output_and_true_exits(self):
        a=proposal('A',A,dict.fromkeys(REQUIRED_GATES,True)); p='/control/native.trace'
        audit={'coverage':'complete-independent-raw-audit','premisesIntact':True,'execEnv':dict(a['execEnv']),
               'engineExit':0,'peerExit':0,'timeout':False,'engineStop':'DUZEVAL_STOP tick=5 reason=peer-stop',
               'processTree':[1,2],'records':[{'pid':1,'op':'write','paths':[p]}],
               'launchSha256':sha256(json.dumps(a,sort_keys=True,separators=(',',':')).encode()).hexdigest(),
               'before':{},'after':{p:'hash'},'wireSha256':a['wireSha256'],'peerValidated':True}
        allowed={('write',p)}
        self.assertEqual(verdict(audit,a,allowed),'NORMALIZED_AUDIT_OK')
        for key,change in [('engineExit',1),('engineExit',False),('peerExit',-9),('timeout',True),('coverage','partial'),('engineStop','console quit'),('records',[]),('execEnv',{**a['execEnv'],'DUZ_SETUP_OBSERVER_FILE':''}),('launchSha256','wrong')]:
            with self.assertRaises(ValueError): verdict({**audit,key:change},a,allowed)
        bad=deepcopy(audit); bad['records'].append({'pid':2,'op':'unlink','paths':['/control/transient.ok']})
        with self.assertRaises(ValueError): verdict(bad,a,allowed|{('unlink','/control/transient.ok')})

if __name__=='__main__': unittest.main(verbosity=2)
