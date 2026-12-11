"""Held offline schema/decoder. Does not produce canonical events or counters."""
from dataclasses import dataclass
from hashlib import sha256
import json
import re

FIREARMS=frozenset({'glock18','usp','m4a1','ak47'})  # proposal subset, not inferred from names


def need(x,why):
    if not x: raise ValueError(why)


def shape(x, keys):
    need(type(x) is dict and set(x)==set(keys.split()), 'wrong record fields')


def obj(items):
    d={}
    for k,v in items:
        need(k not in d,'duplicate key');d[k]=v
    return d


def ident(e, nullable=False):
    if e is None and nullable:return None
    shape(e,'id generation life class')
    need(type(e['id']) is int and e['id']>=0 and type(e['generation']) is int and e['generation']>0 and
         isinstance(e['class'],str) and e['class'] and (e['life'] is None or type(e['life']) is int and e['life']>0),'missing entity generation/life')
    need((e['class']=='player')==(e['life'] is not None),'class/life mismatch')
    need((e['class']=='worldspawn')==(e['id']==0),'world entity ID/class mismatch')
    return (e['id'],e['generation'],e['life'],e['class'])


def concurrent(*entities):
    lives = {}
    for e in entities:
        if e is not None:
            need(lives.setdefault(e[:2], e[2]) == e[2], 'contradictory concurrent life')


def hextoken(x, nonempty=True):
    need(isinstance(x,str) and re.fullmatch(r'(?:[0-9a-f]{2})*',x) and (x or not nonempty),'missing or invalid original payload')
    return bytes.fromhex(x)


@dataclass(frozen=True)
class Decoded:
    original: bytes
    sha256: str
    notices: tuple   # per-notice provenance only, not v1 event fields


def decode(data):
    need(type(data) is bytes and data.endswith(b'\n'),'missing stream terminator')
    lines=data.split(b'\n')[:-1]; need(len(lines)>=2,'missing header/seal')
    rows=[json.loads(l,object_pairs_hook=obj) for l in lines]; h,*body,f=rows
    shape(h,'type attempt round roundKind');need(h['type']=='native-notice-held/1' and isinstance(h['attempt'],str) and h['attempt'] and type(h['round']) is int and h['round']>0 and h['roundKind']=='ordinary','wrong scope/reset round')
    shape(f,'type count prefixSha256');need(f['type']=='stream-seal' and type(f['count']) is int and f['count']==len(body) and f['prefixSha256']==sha256(b'\n'.join(lines[:-1])+b'\n').hexdigest(),'missing/duplicate seal or payload drift')
    damage={}; notices={}; claimed=set(); used_lives=set(); generation_info={}
    def stable(e):
        if e is not None:
            key=e[:2]; need(generation_info.setdefault(key,e[3])==e[3],'contradictory entity generation')
        return e
    for i,r in enumerate(body):
        need(type(r.get('ordinal')) is int and r['ordinal']==i and r.get('attempt')==h['attempt'] and type(r.get('round')) is int and r['round']==h['round'],'ordinal or scope')
        kind=r.get('type');base='type ordinal attempt round '
        if kind=='damage-entry':
            shape(r,base+'call attack actor victim inflictor weapon kind payloadHex'); call=r['call']
            need(type(call) is str and call and call not in damage and type(r['attack']) is str and r['attack'],'duplicate or missing damage entry/attack')
            a,v,p=stable(ident(r['actor'])),stable(ident(r['victim'])),stable(ident(r['inflictor'])); need(a[3]==v[3]=='player','damage seat identity')
            concurrent(a,v,p)
            need(a[:2]!=v[:2],'self damage is not a firearm link')
            need(r['kind']=='firearm' and isinstance(r['weapon'],str) and r['weapon'] in FIREARMS,'unsupported causal firearm ID')
            hextoken(r['payloadHex']);damage[call]=(i,r['attack'],a,v,p,r['weapon'],None)
        elif kind=='notice':
            shape(r,base+'notice victim actor inflictor relation labelHex heldHintHex payloadHex call attack'); n=r['notice']
            a,v,p=stable(ident(r['actor'],True)),stable(ident(r['victim'])),stable(ident(r['inflictor'],True))
            need(v[3]=='player' and type(n) is str and n and n not in notices and v not in used_lives,'missing or duplicate notice/life')
            concurrent(a,v,p)
            expect='null-inflictor' if p is None else 'world-entity' if p[3]=='worldspawn' else 'same-player' if p==a and p[3]=='player' else 'distinct-entity'
            need(r['relation']==expect and (expect!='world-entity' or a is None or a[3]=='worldspawn'),'contradictory relation/class/actor')
            hextoken(r['labelHex']);hextoken(r['payloadHex']);
            if r['heldHintHex'] is not None:hextoken(r['heldHintHex'])
            call=r['call'];attack=r['attack'];need((call is None)==(attack is None),'missing attack association')
            if call is not None:
                need(type(call) is str and call in damage and call not in claimed,'missing/duplicate linked entry')
                d=damage[call];need(d[1:5]==(attack,a,v,p) and d[6] is None and expect=='same-player' and a[:2]!=v[:2],'actor, victim life, instance or linkage contradiction');claimed.add(call)
            notices[n]=(i,v,r,call);used_lives.add(v)
        elif kind=='damage-seal':
            shape(r,base+'call entryOrdinal noticeOrdinal appliedLethal payloadHex');call=r['call']
            need(type(call) is str and call in damage and call in claimed,'missing entry or notice')
            d=damage[call]; need(d[6] is None and type(r['entryOrdinal']) is int and r['entryOrdinal']==d[0] and type(r['noticeOrdinal']) is int and any(z[3]==call and z[0]==r['noticeOrdinal'] for z in notices.values()) and r['appliedLethal'] is True,'duplicate/mismatching seal or nonlethal link')
            hextoken(r['payloadHex']);damage[call]=(*d[:6],i)
        else:raise ValueError('unexpected record (including duplicate stream seal)')
    need(all(d[6] is not None for d in damage.values()),'missing seal or notice')
    output=[]
    for idx,v,r,call in notices.values():
        label=hextoken(r['labelHex']); hint=None if r['heldHintHex'] is None else hextoken(r['heldHintHex']); raw=hextoken(r['payloadHex'])
        direct=(r['relation'],None if r['inflictor'] is None else r['inflictor']['class'],label)
        category={('world-entity','worldspawn',b'world'):'world',('distinct-entity','grenade',b'grenade'):'grenade-entity'}.get(direct)
        result=('corroborated','firearm',damage[call][5]) if call is not None else ('direct',category,None) if category else ('unknown',None,None)
        output.append((idx,v,*result,label,hint,raw))
    return Decoded(data,sha256(data).hexdigest(),tuple(output))
