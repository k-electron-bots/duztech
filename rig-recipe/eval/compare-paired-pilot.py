"""Offline comparison of candidate normalized pilot captures. Never launches a rig."""
import argparse
from hashlib import sha256
import json
import math
import re
from itertools import zip_longest
from pathlib import Path

SCHEMA = 'paired-normalized/3'
KINDS = {'shot', 'hit', 'damage', 'kill'}


def need(ok, reason):
    if not ok:
        raise ValueError(reason)


BOOL_FIELDS = {'alive', 'ducked', 'onGround', 'reloading', 'helmet'}
SCALAR_FIELDS = {'yaw', 'pitch', 'health', 'armor'}
VECTOR_FIELDS = {'feet', 'velocity'}
TEXT_FIELDS = {'team', 'weapon', 'armorType'}
INT_FIELDS = {'clip', 'reserve'}


def finite_token(v):
    return (type(v) is str and bool(re.fullmatch(r'-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?', v))
            and math.isfinite(float(v)))


def valid_state(s):
    if type(s) is not dict or set(s) != BOOL_FIELDS | SCALAR_FIELDS | VECTOR_FIELDS | TEXT_FIELDS | INT_FIELDS:
        return False
    return (all(type(s[k]) is bool for k in BOOL_FIELDS)
            and all(finite_token(s[k]) for k in SCALAR_FIELDS)
            and all(type(s[k]) is list and len(s[k]) == 3 and all(map(finite_token, s[k])) for k in VECTOR_FIELDS)
            and type(s['weapon']) is str and bool(s['weapon'])
            and s['team'] in ('T', 'CT') and s['armorType'] in ('none', 'kevlar', 'vesthelm')
            and all(type(s[k]) is int and s[k] >= 0 for k in INT_FIELDS))


def raw_events(path):
    # Draft lossless ledger contract for the future independent engine producers.
    # No assertion here that current engine outputs supply every required field.
    data = path.read_bytes()
    need(bool(data) and data.endswith(b'\n'), 'empty or incomplete raw event ledger')
    header, *records, footer = [json.loads(line) for line in data.splitlines()]
    need(header == {'type': 'paired-raw-event-ledger/1'}, 'bad raw event ledger header')
    need(footer == {'type': 'end', 'records': len(records)}, 'bad raw event ledger terminator/count')
    result = []
    for i, row in enumerate(records):
        need(type(row) is dict and set(row) == {'eventIndex', 'tick', 'round', 'kind', 'seat', 'actor', 'cause', 'weapon'}
             and type(row['eventIndex']) is int and row['eventIndex'] == i
             and type(row['tick']) is int and row['tick'] >= 0 and row['round'] == 1
             and row['kind'] in KINDS and type(row['seat']) is int
             and type(row['actor']) is int and row['actor'] >= 0
             and all(type(row[k]) is str and row[k] for k in ('cause', 'weapon')), 'malformed raw event')
        result.append(dict(eventIndex=i, decision=row['tick'] // 5, batchIndex=row['tick'] % 5, round=1,
                           layer='event', kind=row['kind'], seat=row['seat'], actor=row['actor'],
                           cause=row['cause'], weapon=row['weapon']))
    return result

def validate(side, command_path, event_path, seats):
    need(side['schema'] == SCHEMA and side['seatCount'] == seats, 'schema or seats')
    raw = command_path.read_bytes()
    need(bool(raw) and raw.endswith(b'\n'), 'empty or incomplete command stream')
    need(sha256(raw).hexdigest() == side['commandsHash'], 'command digest mismatch')
    batches = [json.loads(row) for row in raw.splitlines()]
    for i, group in enumerate(batches):
        need(group['tick'] == 5 * i and len(group['packets']) == seats, 'command cadence/seats')
        for seat, packet in enumerate(group['packets'], 1):
            msg = packet['message']
            need(packet['seat'] == seat and msg['t'] == 'input', 'command seat/type')
            need(len(msg['cmds']) == 5, 'missing command slots')
            for j, cmd in enumerate(msg['cmds']):
                need(cmd['seq'] == side['priorSeq'] + 1 + i * 5 + j and (not cmd['reload'] or j == 0), 'command sequence/reload')
    rows = side['rows']
    need(bool(rows), 'empty capture')
    terminal = side['terminal']
    end = terminal['tick']
    need(type(end) is int and 5 * (len(batches) - 1) < end <= 5 * len(batches), 'terminal tick/cadence')
    need(terminal['status'] in ('first-round-end', 'command-cap') and terminal['round'] == 1,
         'terminal status or second round')
    need(rows[-1]['layer'] == 'terminal' and rows[-1]['kind'] == terminal['status']
         and 5 * rows[-1]['decision'] + rows[-1]['batchIndex'] == end, 'missing terminal row')
    winners = {'T', 'CT', 'draw'}
    need((terminal['winner'] in winners) if terminal['status'] == 'first-round-end'
         else (terminal['winner'] is None and end % 5 == 0 and end == side['commandCap']), 'winner or cap')
    need(rows[-1]['value'] == terminal['winner'], 'terminal result mismatch')
    observed, events = [], []
    last = -1
    for index, r in enumerate(rows):
        d, b = r['decision'], r['batchIndex']
        need(type(d) is int and type(b) is int and 0 <= b < 5, 'bad row cadence')
        tick = 5 * d + b
        need(last <= tick <= end and r['round'] == 1, 'row order/round')
        last = tick
        if r['layer'] == 'boundary':
            need(r['kind'] == 'seat-state' and valid_state(r['value']), 'incomplete or invalid boundary state')
            observed.append((tick, r['seat']))
        elif r['layer'] == 'event':
            need(r['kind'] in KINDS and 1 <= r['seat'] <= seats, 'invalid event')
            events.append(r)
        else:
            need(r['layer'] == 'terminal' and r['seat'] == 0 and index == len(rows) - 1, 'unexpected terminal or layer')
    ticks = [*range(0, end, 5), end]
    need(observed == [(t, s) for t in ticks for s in range(1, seats + 1)], 'missing, extra or unordered boundary seat rows')
    need([r['eventIndex'] for r in events] == list(range(len(events))), 'missing or reordered event index')
    need(events == raw_events(event_path), 'raw event ledger identity mismatch')
    kills = [r for r in events if r['kind'] == 'kill']
    counts = dict(shots=sum(r['kind'] == 'shot' for r in events), deaths=len(kills),
                  gunKills=sum(r['cause'] == 'firearm' and r['actor'] not in (0, r['seat']) for r in kills),
                  selfDeaths=sum(r['actor'] == r['seat'] for r in kills))
    need(counts == side['counters'], f'counter mismatch: expected {counts}, got {side["counters"]}')
    return raw


def compare(a, b, ac, bc, ae, be, seats):
    try:
        need(validate(a, ac, ae, seats) == validate(b, bc, be, seats), 'canonical command bytes differ')
    except (ValueError, TypeError, KeyError, IndexError) as e:
        return {'passed': False, 'reason': str(e)}
    if a['terminal'] != b['terminal']:
        return {'passed': False, 'reason': 'terminal', 'reference': a['terminal'], 'replica': b['terminal']}
    for i, (x, y) in enumerate(zip_longest(a['rows'], b['rows'])):
        if x != y:
            row = x if x is not None else y
            return {'passed': False, 'reason': 'row', 'index': i,
                    'coordinate': {k: row[k] for k in ('decision', 'batchIndex', 'seat', 'layer', 'kind')},
                    'reference': x, 'replica': y}
    return {'passed': True}


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('reference', type=Path)
    p.add_argument('replica', type=Path)
    p.add_argument('--commands', type=Path, nargs=2, required=True)
    p.add_argument('--raw-events', type=Path, nargs=2, required=True)
    p.add_argument('--seats', type=int, choices=(2, 12), required=True)
    a = p.parse_args()
    result = compare(*(json.loads(s.read_bytes()) for s in (a.reference, a.replica)), *a.commands, *a.raw_events, a.seats)
    print(json.dumps(result))
    raise SystemExit(not result['passed'])
