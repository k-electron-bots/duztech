"""Fail-closed verifier for a normalized independent audit, not a raw trace parser."""
from hashlib import sha256
import json

from launcher import OUTPUT, PROFILE
from peer import require

WRITES = {'create', 'open-write', 'write', 'rename', 'unlink', 'mkdir', 'rmdir', 'chmod', 'truncate'}


def verdict(record, launch, allowed):
    required = {'coverage', 'execEnv', 'engineExit', 'peerExit', 'timeout', 'engineStop',
                'processTree', 'records', 'launchSha256', 'before', 'after', 'wireSha256', 'peerValidated', 'premisesIntact'}
    require(set(record) == required, 'audit schema')
    # These assertions must be attested by an independent auditor after verifying raw evidence.
    require(record['coverage'] == 'complete-independent-raw-audit' and record['premisesIntact'] is True, 'coverage or premises')
    digest = sha256(json.dumps(launch,sort_keys=True,separators=(',',':')).encode()).hexdigest()
    require(record['launchSha256'] == digest, 'launch digest')
    require(record['execEnv'] == launch['execEnv'], 'actual exec environment')
    require(type(record['engineExit']) is int and type(record['peerExit']) is int and record['engineExit'] == record['peerExit'] == 0 and record['timeout'] is False, 'unclean process exit')
    require(record['engineStop'] == 'DUZEVAL_STOP tick=5 reason=peer-stop', 'unclean engine stop')
    require(record['wireSha256'] == launch['wireSha256'] and record['peerValidated'] is True, 'wire proof')
    pids = set(record['processTree'])
    require(len(pids) >= 2, 'missing process tree')
    def path_ok(p):
        return isinstance(p, str) and (p.startswith(OUTPUT+'/') or p.startswith(PROFILE+'/')) and all(x not in ('','.','..') for x in p[1:].split('/'))
    for op in record['records']:
        require(set(op) == {'pid','op','paths'} and op['pid'] in pids and op['op'] in WRITES, 'unknown write operation')
        require(len(op['paths']) == (2 if op['op'] == 'rename' else 1), 'unresolved write path')
        for p in op['paths']:
            require(path_ok(p) and (op['op'], p) in allowed, 'unapproved write')
    initial, final = record['before'], record['after']
    changed = {p for p in set(initial)|set(final) if initial.get(p) != final.get(p)}
    paths = {p for op in record['records'] for p in op['paths']}
    require(all(path_ok(p) for p in initial.keys() | final.keys()), 'inventory path')
    require(changed <= paths, 'inventory change not audited')
    require(not any(p.endswith('.ok') or 'observer' in p.lower() for p in set(initial)|set(final)|paths), 'observer output')
    return 'NORMALIZED_AUDIT_OK'
