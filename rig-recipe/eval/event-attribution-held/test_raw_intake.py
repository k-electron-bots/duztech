from hashlib import sha256
import json
import unittest
from raw_intake import ANCHORS,intake

def staged(*spec):
    rows=[]
    for ordinal,(stage,token,fields) in enumerate(spec):
        row=dict(stage=stage,token=token,ordinal=ordinal,**fields)
        if stage in ANCHORS:
            row.update(zip(('physical','logical','anchorSha256'),ANCHORS[stage]))
        rows.append(json.dumps(row).encode()+b'\n')
    return b''.join(rows)

E=('entry','a',{'lifeState':'observed-candidate','rawActor':None,'rawInflictor':None})
H=('handoff','a',{'argsHex':'00ff'})
R=('receiver','a',{'argsHex':'00ff'})
W=('write','a',{'argsHex':'00ff'})
C=('close','a',{'reason':'implementation-return-observed'})
class Fixtures(unittest.TestCase):
 def test_nested_and_exact_retention_no_decoder_promotion(self):
  nested=lambda row:(row[0],'b',row[2])
  raw=staged(E,H,*map(nested,(E,H,R,W,C)),R,W,C)
  x=intake(raw); self.assertEqual(x.original,raw);self.assertEqual(x.digest,sha256(raw).hexdigest());self.assertFalse(x.decoder_ready);self.assertEqual(x.findings,())
 def test_held_cases_quarantined(self):
  for spec,needle in [((('entry','a',{'lifeState':'attach-late'}),H,R,W,C),'unresolved lifecycle'),
    ((E,('close','a',{'reason':'filter-observed'})),'filtered'),
    ((E,H,('close','a',{'reason':'wrapper-bypass-observed'})),'without receiver'),
    ((E,H,R,C),'closed without'),((E,H,R,W,W,C),'duplicate'),((W,),'orphan'),
    ((E,H,('receiver','a',{'argsHex':'ff'}),W,C),'handoff/receiver mismatch'),
    ((E,H,R,('write','a',{'argsHex':'ff'}),C),'receiver/write mismatch'),
    ((E,H,('entry','b',{'lifeState':'missing'}),R),'non-LIFO')]:
   x=intake(staged(*spec)); self.assertFalse(x.decoder_ready); self.assertTrue(any(needle in reason for _,reason in x.findings),x.findings)
 def test_malformed_original_still_retained(self):
  data=staged(E,H)+b'\xff';x=intake(data);self.assertEqual(x.original,data);self.assertIn((b'\xff',False),x.records);self.assertTrue(x.findings)
if __name__=='__main__':unittest.main(verbosity=2)
