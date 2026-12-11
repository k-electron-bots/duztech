"""Tier A native self-repeat gate. Separate corpse motion from gameplay divergences."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

FIELDS = ('team', 'alive', 'feet.x', 'feet.y', 'feet.z', 'vel.x', 'vel.y', 'vel.z',
          'yaw', 'pitch', 'ducked', 'health', 'armor', 'weapon', 'ammo', 'reserve',
          'reloading', 'onGround')
CORPSE_FIELDS = set(FIELDS[2:8]) | {'onGround'}


def trace(path, obs_version):
    snapshots, frames, events, outcomes = {}, {}, [], []
    moment = -1
    end = None
    snapshot_ticks, frame_ticks = [], []
    rows = Path(path).read_text().splitlines()
    assert rows and rows[0] in (f'H 2 {obs_version} 2', f'H 2 {obs_version} 12'), 'unexpected trace header'
    seats = int(rows[0].split()[-1])
    for row in rows[1:]:
        tag, *args = row.split()
        if tag in ('T', 'S'):
            moment = int(args[0])
            (snapshot_ticks if tag == 'S' else frame_ticks).append(moment)
            if tag == 'S' and int(args[3]):
                outcomes.append((moment, int(args[3]), int(args[2])))
        elif tag == 'E':
            events.append((int(args[4]), args[:4] + args[5:]))
        elif tag in ('P', 'F'):
            table = snapshots if tag == 'P' else frames
            key = (moment, int(args[0]))
            assert key not in table
            table[key] = args[1:1+len(FIELDS)]
        elif tag == 'Q':
            assert end is None and row == rows[-1]
            end = int(args[0]), args[1]
    assert end and end[1] in ('round-complete', 'peer-stop')
    assert frames and snapshots, 'trace missing full state or observations'
    assert frame_ticks == list(range(end[0])), 'missing or repeated command frames'
    assert snapshot_ticks[0] == 0 and snapshot_ticks[-1] == end[0]
    assert snapshot_ticks[:-1] == list(range(0,end[0],5)), 'decision cadence mismatch'
    for table, ticks in ((snapshots, snapshot_ticks), (frames, frame_ticks)):
        assert set(table) == {(t, seat) for t in ticks for seat in range(1,seats+1)}, 'incomplete seat state'
        assert all(len(state) == len(FIELDS) for state in table.values()), 'incomplete native state'
    assert [t for t,_ in events] == sorted(t for t,_ in events), 'unordered events'
    return snapshots, frames, events, outcomes, end


def coordinate(tick, seat, layer, field, reference, repeat):
    return dict(decision=tick//5, batchIndex=tick%5, tick=tick, seat=seat, layer=layer,
                field=field, reference=reference, repeat=repeat)


def compare(a, b, a_obs=3, b_obs=3):
    a, b = trace(a, a_obs), trace(b, b_obs)
    gating, corpse = [], []
    for idx, layer in [(0, 'decision-state'), (1, 'post-command')]:
        for k in sorted(set(a[idx]) | set(b[idx])):
            l, r = a[idx].get(k), b[idx].get(k)
            if l is None or r is None:
                gating.append(coordinate(*k, layer, 'row', l, r))
                continue
            dead = l[1] == r[1] == '0'
            for field, x, y in zip(FIELDS, l, r):
                if float(x) == float(y):
                    continue
                row = coordinate(*k, layer, field, x, y)
                if dead and field in CORPSE_FIELDS:
                    corpse.append(row)
                elif idx == 0:
                    gating.append(row)
    for i, layer in [(2, 'event'), (3, 'outcome')]:
        for j in range(max(len(a[i]), len(b[i]))):
            l = a[i][j] if j < len(a[i]) else None
            r = b[i][j] if j < len(b[i]) else None
            if l != r:
                tick = min(x[0] for x in (l, r) if x is not None)
                gating.append(coordinate(tick, None, layer, f'event#{j}', l, r))
    if a[4] != b[4]:
        gating.append(coordinate(min(a[4][0], b[4][0]), None, 'terminal', 'end', a[4], b[4]))
    first, first_corpse = [min(x, key=lambda y: y['tick']) if x else None for x in (gating, corpse)]
    return dict(passed=not gating, firstDivergence=first, firstCorpseDivergence=first_corpse,
                corpseDifferences=len(corpse), gatingDifferences=len(gating),
                suspectPairing=bool(first and first_corpse and first_corpse['tick'] <= first['tick']))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('trace1', type=Path)
    parser.add_argument('trace2', type=Path)
    parser.add_argument('--command-streams', type=Path, nargs=2)
    parser.add_argument('--obs-versions', type=int, choices=(3, 4), nargs=2, default=(3, 3))
    args = parser.parse_args()
    result = compare(args.trace1, args.trace2, *args.obs_versions)
    if args.command_streams:
        a, b = [sha256(f.read_bytes()).hexdigest() for f in args.command_streams]
        result['commandInputHash'] = a if a == b else None
        if a != b:
            result['passed'] = False
            result['notComparable'] = 'replay command inputs differ'
    print(json.dumps(result, indent=2))
    raise SystemExit(not result['passed'])
