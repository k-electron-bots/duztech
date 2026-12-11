"""Synthetic completeness, digest and divergence controls; no execution of either engine."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent

def command(fire):
    return (json.dumps({'tick': 0, 'packets': [
        {'seat': s, 'message': {'t': 'input', 'cmds': [
            {'seq': i + 1, 'reload': False, 'fire': fire} for i in range(5)]}}
        for s in (1, 2)]}) + '\n').encode()


def case(raw):
    states = [dict(decision=0, batchIndex=i, seat=s, round=1, layer='boundary',
                   kind='seat-state', value=dict(alive=s == 1 or i == 0, armor='100', health='100',
                   helmet=False, team='T' if s == 1 else 'CT', armorType='kevlar', yaw='0', pitch='0',
                   feet=['0','0','0'], velocity=['0','0','0'], weapon='usp', clip=12, reserve=24,
                   ducked=False, onGround=True, reloading=False))
              for i in (0, 3) for s in (1, 2)]
    events = [dict(decision=0, batchIndex=2, round=1, layer='event', **data) for data in (
        dict(kind='shot', seat=1, eventIndex=0, actor=1, cause='firearm', weapon='usp'),
        dict(kind='kill', seat=2, eventIndex=1, actor=1, cause='firearm', weapon='usp'))]
    terminal = dict(decision=0, batchIndex=3, seat=0, round=1, layer='terminal', kind='first-round-end', value='T')
    return dict(schema='paired-normalized/3', seatCount=2, priorSeq=0, commandsHash=sha256(raw).hexdigest(),
                sourceEventCount=2, commandCap=5, terminal=dict(tick=3, status='first-round-end', round=1, winner='T'),
                counters=dict(shots=1, deaths=1, gunKills=1, selfDeaths=0),
                rows=states[:2] + events + states[2:] + [terminal])


with tempfile.TemporaryDirectory() as tmp:
    d = Path(tmp)
    a = case(command(True))
    changed = command(False)
    raw_ref, raw_rep = (HERE / 'fixtures' / 'paired-pilot' / f'{side}.synthetic-raw-events.jsonl'
                        for side in ('reference', 'replica'))
    tests = [('positive', a, a, command(True), command(True), None)]
    for name, error in [('armor', 'row'), ('counter', 'counter mismatch'), ('empty', 'empty capture'),
                        ('missing-row', 'missing, extra or unordered'), ('truncated', 'missing terminal row'),
                        ('missing-event', 'raw event ledger identity mismatch'), ('self-consistent-omission', 'raw event ledger identity mismatch'), ('equal-incomplete', 'incomplete or invalid boundary state'), ('second-round', 'terminal status or second round')]:
        b = deepcopy(a)
        if name == 'armor': b['rows'][1]['value']['armor'] = '0'
        if name == 'counter': b['counters']['gunKills'] = 0
        if name == 'empty': b['rows'] = []
        if name == 'missing-row': del b['rows'][1]
        if name == 'truncated': b['rows'].pop()
        if name in ('missing-event', 'self-consistent-omission'): del b['rows'][3]
        if name == 'self-consistent-omission':
            b['sourceEventCount'] = 1
            b['counters'].update(deaths=0, gunKills=0)
        if name == 'equal-incomplete': b['rows'][0]['value'] = {'alive': True}
        if name == 'second-round': b['terminal']['round'] = 2
        tests.append((name, b if name in ('empty', 'equal-incomplete', 'self-consistent-omission') else a, b, command(True), command(True), error))
    tests.extend([('stale-command-digest', a, a, command(True), changed, 'command digest mismatch'),
                  ('changed-command-with-fresh-digest', a, case(changed), command(True), changed, 'canonical command bytes differ')])
    for name, ref, candidate, l, r, error in tests:
        paths = [d / f for f in ('ref.json', 'sim.json', 'a.jsonl', 'b.jsonl')]
        for p, data in zip(paths, [json.dumps(ref).encode(), json.dumps(candidate).encode(), l, r]):
            p.write_bytes(data)
        x = subprocess.run([sys.executable, str(HERE / 'compare-paired-pilot.py'), str(paths[0]), str(paths[1]),
                            '--commands', str(paths[2]), str(paths[3]), '--raw-events', str(raw_ref), str(raw_rep), '--seats', '2'], capture_output=True, text=True)
        assert x.returncode == int(error is not None), (name, x)
        assert error is None or error in json.loads(x.stdout)['reason'], (name, x)
        print(f'{name}: {x.stdout.strip()}')
