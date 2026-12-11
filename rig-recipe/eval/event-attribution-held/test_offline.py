from dataclasses import replace
import unittest
from classify import Notice, Damage, classify
N=Notice('synthetic',1,4,'fire-1',2,'spawn2-1',1,'same-player','player','usp','usp')
D=Damage('synthetic',1,2,'fire-1',2,'spawn2-1',1,'fire-invocation-and-applied-damage','glock18','firearm',True)
class Fixture(unittest.TestCase):
 def test_switched_or_dropped_with_only_notice_unknown(self):
  for n in (N,replace(N,engine_name='world',held_item=None),replace(N,engine_name='knife',held_item='knife')):
   self.assertEqual(classify(n,[])['confidence'],'unknown')
 def test_unique_scoped_lethal_chain_not_held_item(self):
  for item in ('usp','knife',None):
   x=classify(replace(N,held_item=item),[D]);self.assertEqual((x['confidence'],x['weapon'],x['evidence']),('corroborated','glock18',(2,4)))
 def test_world_and_nonplayer(self):
  self.assertEqual(classify(replace(N,actor=None,relation='world-entity',inflictor_class='worldspawn',engine_name='world'),[D])['cause'],'world')
  self.assertEqual(classify(replace(N,actor=None,relation='distinct-entity',inflictor_class='func_door',engine_name='door'),[D])['confidence'],'unknown')
  g=classify(replace(N,relation='distinct-entity',inflictor_class='grenade',engine_name='grenade'),[])
  self.assertEqual((g['confidence'],g['cause'],g['weapon']),('direct','grenade-entity',None))
 def test_ambiguous_unsealed_wrong_scope_and_trace_only(self):
  for chain in ([D,replace(D,ordinal=3)],[replace(D,victim_life='older')],[replace(D,attack='other')],[replace(D,rnd=2)],
      [replace(D,attempt='other')],[replace(D,ordinal=8)],[replace(D,lethal_applied=False)],
      [replace(D,producer='trace-hit-only')],[replace(D,producer='held-item')],[replace(D,causal_weapon=None)]):
   self.assertEqual(classify(N,chain)['confidence'],'unknown')
  self.assertEqual(classify(replace(N,actor=2),[replace(D,actor=2)])['confidence'],'unknown')
if __name__=='__main__':unittest.main(verbosity=2)
