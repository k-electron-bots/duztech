"""Lossless pre-decoder quarantine for synthetic raw call-stage fixtures."""
from dataclasses import dataclass
from hashlib import sha256
import json
import re

ANCHORS={
 'entry':(4154,4109,'19d05da67c3caa47d190edf49c9dfdd420e37d8d81dfa22e45e43ef3687275b0'),
 'handoff':(4191,4146,'5fc445c7403f96e05dc68384418c752e273a3b8adffcf7f60323599262c1de87'),
 'receiver':(5437,5392,'9bc07766d58ccbd18da01709e17d7da12cb058970ff806a69560cdc1c69b10b8'),
 'write':(5446,5401,'1405b75319c9186d0c469e7ab88ad75aac2b8d977654a22dd6d75641a27ba119'),
}
MAX_PARSE_LINE=65536
MAX_PARSE_RECORDS=4096
STAGES=frozenset(ANCHORS)|{'close'}

def valid_args(value):
    return type(value) is str and bool(value) and re.fullmatch(r'(?:[0-9a-f]{2})+',value) is not None


PREIMAGE='a0726406bab617fa91d56692b6b10d6ae476b3b78e5e6233fed91cd5b034cdd9'

@dataclass(frozen=True)
class Intake:
    original: bytes
    digest: str
    records: tuple  # line bytes and actual framing status; preserve malformed rows
    findings: tuple
    decoder_ready: bool = False  # this stage never supplies verified life IDs


def intake(raw):
    if type(raw) is not bytes: raise TypeError('raw bytes required')
    findings=[]; stack=[]; used=set(); frames=raw.split(b'\n'); terminated=frames[-1]==b''
    def issue(n, why): findings.append((n,why))
    if not terminated:issue(len(frames)-1,'truncated framing')
    lines=frames[:-1] if terminated else frames
    def pairs(items):
        out={}
        for k,v in items:
            if k in out: raise ValueError('duplicate key')
            out[k]=v
        return out
    for i,line in enumerate(lines):
        if i>=MAX_PARSE_RECORDS:
            issue(i,'record parse budget exceeded; remaining bytes retained');break
        if len(line)>MAX_PARSE_LINE:
            issue(i,'row parse budget exceeded; bytes retained');continue
        try:r=json.loads(line,object_pairs_hook=pairs)
        except (ValueError,UnicodeError,RecursionError):issue(i,'unreadable or excessively nested record');continue
        if type(r) is not dict or type(r.get('ordinal')) is not int or r['ordinal']!=i:
            issue(i,'invalid ordinal');continue
        mode=r.get('stage'); token=r.get('token')
        if type(mode) is not str or mode not in STAGES:
            issue(i,'invalid stage type or value');continue
        if type(token) is not str or not token:issue(i,'missing scope token');continue
        if mode in ANCHORS and (r.get('physical'),r.get('logical'),r.get('anchorSha256'))!=ANCHORS[mode]:issue(i,'anchor drift')
        if mode=='entry':
            if token in used or len(stack)>=8:issue(i,'duplicate token or depth overflow');continue
            used.add(token);stack.append({'token':token,'state':'entry','handoff':None,'receiver':None,'lines':[i]})
            # Even an asserted reviewed value remains unverified at intake.
            if r.get('lifeState') not in ('observed-candidate','attach-late','missing','stale','wrap','not-ordinary'):
                issue(i,'unknown lifecycle claim')
            if r.get('lifeState')!='observed-candidate':issue(i,'unresolved lifecycle')
            continue
        if not stack or stack[-1]['token']!=token:
            issue(i,'orphan or non-LIFO call stage');continue
        s=stack[-1]; s['lines'].append(i)
        if mode=='handoff' and s['state']=='entry':
            if not valid_args(r.get('argsHex')):issue(i,'invalid raw handoff encoding')
            s['handoff']=r.get('argsHex');s['state']='handoff'
        elif mode=='receiver' and s['state']=='handoff':
            s['receiver']=r.get('argsHex');s['state']='receiver'
            if not valid_args(s['receiver']) or s['handoff']!=s['receiver']:issue(i,'handoff/receiver mismatch')
        elif mode=='write' and s['state']=='receiver':
            if not valid_args(r.get('argsHex')) or s['receiver']!=r['argsHex']:issue(i,'receiver/write mismatch')
            s['state']='write'
        elif mode=='close':
            state=s['state'];reason=r.get('reason')
            if state=='entry' and reason=='filter-observed':issue(i,'filtered entry, no observed handoff')
            elif state=='handoff' and reason=='wrapper-bypass-observed':issue(i,'handoff without receiver')
            elif state!='write' or reason!='implementation-return-observed':issue(i,'scope closed without verified write')
            stack.pop()
        else:issue(i,'duplicate or invalid call stage')
    for s in stack:issue(s['lines'][-1],'unclosed call scope')
    return Intake(raw,sha256(raw).hexdigest(),tuple((l, i<len(lines)-1 or terminated) for i,l in enumerate(lines)),tuple(findings))
