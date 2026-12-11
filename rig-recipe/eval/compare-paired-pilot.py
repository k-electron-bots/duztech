"""Offline v1 normalized-pair comparator. Does not launch either engine."""
import argparse
import json
from itertools import zip_longest
from pathlib import Path


def compare(a, b):
    for side in (a, b):
        if side['schema'] != 'paired-normalized/1':
            return {'passed': False, 'reason': 'schema'}
        events = [r for r in side['rows'] if r['layer'] == 'event']
        kills = [r for r in events if r['kind'] == 'kill']
        counts = dict(shots=sum(r['kind'] == 'shot' for r in events),
                      deaths=len(kills),
                      gunKills=sum(r['cause'] == 'firearm' and r['actor'] not in (0, r['seat']) for r in kills),
                      selfDeaths=sum(r['actor'] == r['seat'] for r in kills))
        if counts != side['counters']:
            return {'passed': False, 'reason': 'counter', 'expected': counts, 'got': side['counters']}
    if a['commandsHash'] != b['commandsHash']:
        return {'passed': False, 'reason': 'commandsHash'}
    for i, (x, y) in enumerate(zip_longest(a['rows'], b['rows'])):
        if x != y:
            row = x if x is not None else y
            return {'passed': False, 'reason': 'row', 'index': i,
                    'coordinate': {k: row[k] for k in ('decision', 'batchIndex', 'seat', 'layer', 'kind')},
                    'reference': x, 'replica': y}
    return {'passed': True}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reference', type=Path)
    parser.add_argument('replica', type=Path)
    args = parser.parse_args()
    result = compare(*(json.loads(p.read_bytes()) for p in (args.reference, args.replica)))
    print(json.dumps(result))
    raise SystemExit(not result['passed'])
