"""Offline provenance oracle, not a native producer or canonical ledger writer."""
from dataclasses import dataclass


@dataclass(frozen=True)
class Notice:
    attempt: str
    rnd: int
    ordinal: int
    attack: str | None
    victim: int
    victim_life: str
    actor: int | None
    relation: str
    inflictor_class: str | None
    engine_name: str
    held_item: str | None


@dataclass(frozen=True)
class Damage:
    attempt: str
    rnd: int
    ordinal: int
    attack: str
    victim: int
    victim_life: str
    actor: int
    producer: str
    causal_weapon: str | None
    causal_kind: str
    lethal_applied: bool


# Proposed explicit, reviewed cases only. Namespace labels are source facts,
# not a generic rule that an arbitrary entity named weapon_* caused damage.
DIRECT = {('world-entity','worldspawn','world'): ('world',None),
          ('distinct-entity','grenade','grenade'): ('grenade-entity',None)}


def classify(notice, links):
    direct = DIRECT.get((notice.relation, notice.inflictor_class, notice.engine_name))
    if direct is not None and (notice.relation != 'world-entity' or notice.actor is None):
        return {'confidence':'direct', 'cause':direct[0], 'weapon':direct[1], 'evidence':(notice.ordinal,)}
    # Entity classname alone does not identify grenade subtype or a held weapon.
    if (notice.relation!='same-player' or notice.inflictor_class!='player' or notice.actor is None or
            notice.actor==notice.victim or not notice.attack):
        return {'confidence':'unknown','cause':None,'weapon':None,'evidence':(notice.ordinal,)}
    same = [d for d in links if (d.attempt,d.rnd,d.attack,d.victim,d.victim_life,d.actor)==
            (notice.attempt,notice.rnd,notice.attack,notice.victim,notice.victim_life,notice.actor)]
    # The notice may occur nested inside the applied-damage callback. The
    # damage record was reserved at entry, but is only usable after sealing.
    if len(same)==1:
        d=same[0]
        if (d.ordinal < notice.ordinal and d.producer=='fire-invocation-and-applied-damage' and
                d.lethal_applied is True and d.causal_kind=='firearm' and d.causal_weapon):
            return {'confidence':'corroborated','cause':'firearm','weapon':d.causal_weapon,'evidence':(d.ordinal,notice.ordinal)}
    return {'confidence':'unknown','cause':None,'weapon':None,'evidence':(notice.ordinal,)}
