"""Strict raw comparison of a historical OBS 3 trace against OBS 4 preflight."""
import argparse
import json
import math
from itertools import zip_longest
from pathlib import Path

CORPSE_FIELDS = {4: 'feet.x', 5: 'feet.y', 6: 'feet.z', 7: 'vel.x',
                 8: 'vel.y', 9: 'vel.z', 19: 'onGround'}


def compare(reference, candidate):
    a, b = [p.read_bytes().splitlines(keepends=True) for p in (reference, candidate)]
    if not a or not b or (a[0], b[0]) != (b'H 2 3 2\n', b'H 2 4 2\n'):
        raise ValueError('expected exact protocol 2 headers: OBS 3 -> OBS 4, two seats')
    tick, first_corpse, corpse_fields = None, None, 0
    for number, (left, right) in enumerate(zip_longest(a[1:], b[1:]), 2):
        if left is None or right is None:
            raise ValueError(f'line {number}: row missing on one side')
        x, y = [row.removesuffix(b'\n').split(b' ') for row in (left, right)]
        if x[0] in (b'S', b'T'):
            tick = int(x[1])
        if left == right:
            continue
        prefix = f'line {number}, tick {tick}, {x[0].decode()}'
        if (x[0] not in (b'F', b'P') or x[:4] != y[:4] or x[3] != b'0'
                or len(x) != len(y) or not left.endswith(b'\n') or not right.endswith(b'\n')):
            raise ValueError(f'{prefix}: raw row mismatch: {left!r} vs {right!r}')
        for index, (u, v) in enumerate(zip(x, y)):
            if u == v:
                continue
            if index not in CORPSE_FIELDS or not u or not v:
                raise ValueError(f'{prefix}, seat {x[1].decode()}, field {index}: {u!r} vs {v!r}')
            # Permit only actual numeric kinematics changes, not formatting-only drift.
            old, new = float(u), float(v)
            if not (math.isfinite(old) and math.isfinite(new)):
                raise ValueError(f'{prefix}: nonfinite corpse field {index}')
            if old == new:
                raise ValueError(f'{prefix}: formatting mismatch in corpse field {index}')
            corpse_fields += 1
            if first_corpse is None:
                first_corpse = dict(line=number, tick=tick, row=x[0].decode(),
                                    seat=int(x[1]), field=CORPSE_FIELDS[index],
                                    reference=u.decode(), candidate=v.decode())
    if a[-1] != b'Q 101 round-complete\n' or sum(row.startswith(b'E ') for row in a) != 7:
        raise ValueError('scripted reference must contain seven events and finish at tick 101')
    return dict(passed=True, corpseFields=corpse_fields, firstCorpse=first_corpse)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('reference', type=Path)
    p.add_argument('candidate', type=Path)
    p.add_argument('--commands', type=Path, nargs=2, required=True)
    a = p.parse_args()
    try:
        if a.commands[0].read_bytes() != a.commands[1].read_bytes():
            raise ValueError('command stream bytes differ')
        print(json.dumps(compare(a.reference, a.candidate)))
    except (ValueError, IndexError) as exc:
        p.exit(1, f'FAIL: {exc}\n')


if __name__ == '__main__':
    main()
