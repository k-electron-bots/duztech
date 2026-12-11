from copy import deepcopy
from hashlib import sha256
import json
import unittest
from decode_notice import decode

H={'type':'native-notice-held/1','attempt':'synthetic-01','round':1,'roundKind':'ordinary'}
def player(i, life=1):return dict(id=i,generation=1,life=life,**{'class':'player'})
A=player(1);V=player(2)
N=dict(type='notice',notice='n',victim=V,actor=A,inflictor=A,relation='same-player',labelHex='757370',heldHintHex='6b6e696665',payloadHex='00ff0a',call=None,attack=None)
D=dict(type='damage-entry',call='d',attack='a',actor=A,victim=V,inflictor=A,weapon='glock18',kind='firearm',payloadHex='01')
S=dict(type='damage-seal',call='d',entryOrdinal=0,noticeOrdinal=1,appliedLethal=True,payloadHex='02')
def line(x):return json.dumps(x,separators=(',',':'),sort_keys=True).encode()+b'\n'
def body(rows, header=H):return line(header)+b''.join(line(dict(ordinal=i,attempt='synthetic-01',round=1,**r)) for i,r in enumerate(rows))
def raw(rows, header=H):
 p=body(rows,header);return p+line(dict(type='stream-seal',count=len(rows),prefixSha256=sha256(p).hexdigest()))
def linked():return [deepcopy(D),deepcopy(dict(N,call='d',attack='a')),deepcopy(S)]
class Cases(unittest.TestCase):
 def test_exact_label_hint_original_and_unknown(self):
  data=raw([dict(N,labelHex='ff5500',heldHintHex='6b6e696665')]); d=decode(data);self.assertEqual(d.original,data);self.assertEqual(d.sha256,sha256(data).hexdigest());self.assertEqual(d.notices[0][2:],('unknown',None,None,b'\xffU\0',b'knife',b'\0\xff\n'))
 def test_sealed_link_and_distinct_direct_entity(self):
  self.assertEqual(decode(raw(linked())).notices[0][2:5],('corroborated','firearm','glock18'))
  g=dict(id=7,generation=2,life=None,**{'class':'grenade'});n=dict(N,relation='distinct-entity',inflictor=g,labelHex=b'grenade'.hex())
  self.assertEqual(decode(raw([n])).notices[0][2:5],('direct','grenade-entity',None))
 def test_missing_duplicate_and_tampered(self):
  d,n,s=linked(); tests=[raw([d,n]),raw([d,s]),raw([n]),raw([d,n,n,s]),raw([d,n,s,s]),raw([N,N]),body([N]),raw([N]).replace(b'00ff0a',b'00fe0a'),raw([N])+line({'type':'stream-seal'})]
  for t in tests:
   with self.assertRaises(ValueError):decode(t)
 def test_wrong_life_actor_instance_relation_reset_and_firearm(self):
  for idx, update in [(0,{'weapon':'knife'}),(0,{'weapon':'weapon_glock18'}),(1,{'victim':player(2,2)}),(1,{'actor':player(3),'inflictor':player(3)}),(1,{'inflictor':dict(A,generation=3)}),(1,{'relation':'world-entity'}),(1,{'inflictor':None}),(2,{'appliedLethal':False}),(2,{'entryOrdinal':1})]:
   r=linked();r[idx].update(update)
   with self.subTest(update=update),self.assertRaises(ValueError):decode(raw(r))
  with self.assertRaises(ValueError):decode(raw([N],dict(H,roundKind='complete-reset')))
 def test_malformed_self_death_cannot_create_firearm_credit(self):
  wrong_life=player(1,2)
  d,n,s=linked(); d.update(victim=wrong_life); n.update(victim=wrong_life)
  # Entry, nested notice and seal agree, but actor/victim are one allocation.
  with self.assertRaisesRegex(ValueError,'contradictory concurrent life'):decode(raw([d,n,s]))
  with self.assertRaisesRegex(ValueError,'contradictory concurrent life'):decode(raw([dict(N,victim=wrong_life)]))
  with self.assertRaisesRegex(ValueError,'contradictory concurrent life'):
   decode(raw([dict(N,relation='distinct-entity',inflictor=player(2,2))]))
  with self.assertRaisesRegex(ValueError,'self damage'):
   decode(raw([dict(d,victim=A),dict(n,victim=A),s]))
  self.assertEqual(decode(raw([dict(N,victim=A)])).notices[0][2:5],('unknown',None,None))
if __name__=='__main__':unittest.main(verbosity=2)
