"""Extract preserved native fields from the existing OBS 4 scripted trace offline.

This is a raw-source extractor, not the cross-engine canonical event normalizer.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path

KIND = {1: 'shot', 2: 'step', 3: 'dry', 4: 'reload', 5: 'zoom', 6: 'land',
        7: 'kill', 8: 'trace-hit', 9: 'applied-damage'}


def extract(path):
    raw = path.read_bytes()
    lines = raw.splitlines()
    if not lines or lines[0] not in (b'H 2 4 2', b'H 2 4 12') or not raw.endswith(b'\n'):
        raise ValueError('need complete OBS 4 native trace')
    rows, pending, winner = [], 0, None
    for i, line in enumerate(lines[1:], 2):
        tag, *fields = line.decode('ascii').split(' ')
        if winner is not None and tag in ('S', 'T'):
            raise ValueError('state after first terminal boundary')
        if tag == 'S':
            if pending:
                raise ValueError('missing declared event rows')
            tick, _, _, side, pending = map(int, fields)
            if side:
                winner = (tick, side)
        elif tag == 'E':
            if not pending:
                raise ValueError('undeclared event row')
            kind, seat, weapon, arg, tick, group, dmg_type, amount, hp, armor = fields
            k = KIND[int(kind)]
            row = dict(index=len(rows), line=i, tick=int(tick), kind=k, seat=int(seat),
                       heldWeaponId=int(weapon), sourceArgument=int(arg), raw=line.decode('ascii'))
            if k in ('trace-hit', 'applied-damage'):
                row.update(hitgroup=int(group), damageType=int(dmg_type), amountToken=amount)
            if k == 'applied-damage':
                row.update(postHealthToken=hp, postArmorToken=armor, nonPositivePostHealth=float(hp) <= 0)
            rows.append(row)
            pending -= 1
        elif tag == 'Q':
            if pending or i != len(lines):
                raise ValueError('incomplete or early terminal')
            tick, reason = fields
            if winner is None or winner[0] != int(tick) or reason != 'round-complete':
                raise ValueError('not an authoritative first-round completion')
            return dict(schema='hlds-observed-events/1', rawTraceSha256=sha256(raw).hexdigest(),
                        rawEvents=rows, terminal=dict(tick=int(tick), winnerCode=winner[1],
                                                     terminalRow=line.decode('ascii')))
        elif tag not in ('P', 'V', 'T', 'F'):
            raise ValueError('unexpected row')
    raise ValueError('missing terminal')


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('trace', type=Path)
    print(json.dumps(extract(p.parse_args().trace)))
