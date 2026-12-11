"""Fail-closed, offline checker for a proposed start-attestation envelope."""
import argparse
import json
from pathlib import Path

KIT = {'T': ('glock18', 20, 40), 'CT': ('usp', 12, 24)}


def check(a, b):
    for data, clock in ((a, 'real-time'), (b, 'virtual')):
        if (data['schema'], data['round'], data['boundary'], data['clock']) != ('paired-start/1', 1, 'pre-command', clock):
            return 'start schema or boundary mismatch'
        if data['rules'] != {'freezeSeconds': 6, 'autobalance': False, 'limitTeams': 0, 'nativeSpawns': True}:
            return 'effective rules not attested'
        if data['smokePlacement'] is not False or len(data['seats']) != 12:
            return 'smoke mode or incomplete seating'
        if type(data['setupNotifications']) is not list:
            return 'missing ordered setup notifications'
        for i, seat in enumerate(data['seats'], 1):
            team = 'T' if i % 2 else 'CT'
            gun, clip, reserve = KIT[team]
            if (seat['seat'], seat['team'], seat['hp'], seat['armor'], seat['armorType'], seat['helmet']) != (i, team, 100, 100, 'kevlar', False):
                return f'seat {i}: fresh-spawn vital or armor mismatch'
            if seat['active'] != gun or seat['inventory'] != [dict(weapon=gun, clip=clip, reserve=reserve), dict(weapon='knife', clip=0, reserve=0)]:
                return f'seat {i}: incomplete or unexpected inventory'
            if len(seat['feet']) != 3 or len(seat['view']) != 2 or not all(isinstance(x, str) and x for x in seat['feet'] + seat['view']):
                return f'seat {i}: missing canonical position or view'
    for x, y in zip(a['seats'], b['seats']):
        if x != y:
            return f'seat {x["seat"]}: start fields differ'
    if a['setupNotifications'] != b['setupNotifications']:
        return 'setup notification streams differ; preserve and review separately'
    return None


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('reference', type=Path)
    p.add_argument('replica', type=Path)
    args = p.parse_args()
    try:
        error = check(*(json.loads(x.read_bytes()) for x in (args.reference, args.replica)))
    except (ValueError, KeyError, TypeError) as exc:
        error = f'bad or incomplete attestation: {exc}'
    print(json.dumps(dict(passed=error is None, reason=error)))
    raise SystemExit(error is not None)
