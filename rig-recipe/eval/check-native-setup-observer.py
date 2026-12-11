"""Parse source-candidate evidence offline. No game/binary imports or calls."""
from collections import Counter
from decimal import Decimal, InvalidOperation
import json
from pathlib import Path
import re
import sys


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def scalar(s):
    require(re.fullmatch(r'-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?', s), 'malformed clock or state')
    n = Decimal(s)
    require(n.is_finite(), 'nonfinite clock or state')
    return n


def bit(s):
    require(s in ('0', '1'), 'invalid phase bit')
    return int(s)


def analyze(text, receipt):
    lines = text.splitlines()
    require(text.endswith('\n') and len(lines) >= 3, 'missing or truncated stream')
    header = lines[0].split()
    require(len(header) == 3 and header[:2] == ['D', '2'] and re.fullmatch(r'[A-Za-z0-9_-]+', header[2]), 'invalid header')
    footer = lines[-1].split()
    require(len(footer) == 4 and footer[:3] == ['Z', header[2], str(len(lines) - 2)]
            and footer[3] in ('peer-stop', 'round-complete'), 'missing/invalid completion footer')
    require(receipt == f'OK 2 {header[2]} {footer[2]} {footer[3]}\n', 'missing/mismatched IO receipt')
    last_round, last_time, phase = 0, None, None
    onset, end, initial_remainder = None, None, None
    round_markers, starts, ends = {}, {}, {}
    excluded_rounds = set()
    neutrals, equips, notices = [], [], []
    first = None
    for expected, line in enumerate(lines[1:-1]):
        o, r, raw_time, frame, kind, *fields = line.split()
        require(o == str(expected), 'missing or reordered ordinal')
        r, clock = int(r), scalar(raw_time)
        require(clock >= 0 and scalar(frame) >= 0 and (last_time is None or clock >= last_time), 'backward or negative clock')
        last_time = clock
        require((expected == 0) == (kind == 'initial-state'), 'initial-state must appear once, first')
        if kind == 'round':
            require(r == last_round + 1, 'invalid round boundary')
            require(len(fields) == 2, 'invalid round marker')
            recorded, reset = map(bit, fields)
            require(recorded == phase, 'unlogged phase transition at round marker')
            round_markers[r] = recorded
            if reset:
                excluded_rounds.add(r)
            last_round = r
            onset, end, initial_remainder = None, None, None
            continue
        require(r == last_round, 'row carries an undeclared round')
        if kind in ('initial-state', 'freeze-edge'):
            require(len(fields) == (1 if kind == 'initial-state' else 3), 'bad phase row')
            if kind == 'initial-state':
                phase = bit(fields[0])
                initial_remainder = clock if phase else None
            else:
                before, after = map(bit, fields[:2])
                reason = fields[2]
                require(before != after and phase == before, 'missing, duplicate or inconsistent transition')
                require((reason in ('restart', 'career') and after == 1) or
                        (reason in ('freeze-end', 'commence') and after == 0), 'unsupported edge reason/direction')
                phase = after
                if reason in ('commence', 'career'):
                    excluded_rounds.add(r)
                    initial_remainder = None
                elif reason == 'restart':
                    require(r in round_markers and onset is None and end is None, 'unexpected restart edge')
                    starts[r] = onset = clock
                elif reason == 'freeze-end':
                    require(end is None, 'multiple freeze exits in one round')
                    ends[r] = end = clock
            continue
        if kind == 'nonordinary-phase':
            require(len(fields) == 2 and bit(fields[0]) == phase and
                    (fields[0], fields[1]) in (('0', 'commence'), ('1', 'career')), 'invalid nonordinary phase record')
            excluded_rounds.add(r)
            initial_remainder = None
        elif kind == 'first-command':
            require(first is None and len(fields) == 3 and fields[0] == '0' and fields[1] in ('2', '12') and bit(fields[2]) == phase, 'invalid first-command boundary')
            first = {'ordinal': expected, 'round': r, 'engineTime': raw_time, 'frameTime': frame,
                     'bridgeTick': 0, 'seats': int(fields[1]), 'frozen': bool(phase)}
        elif kind == 'pre-header-neutral':
            require(first is None and len(fields) == 1 and 1 <= int(fields[0]) <= 12, 'invalid neutral row')
            neutrals.append({'seat': int(fields[0]), 'round': r, 'ordinal': expected, 'engineTime': raw_time, 'frameTime': frame})
        elif kind == 'equip-complete':
            require(len(fields) >= 12 and 1 <= int(fields[0]) <= 32, 'malformed equip row')
            list(map(scalar, fields[:12]))
            require(all(re.fullmatch(r'i:\d+:\d+:-?\d+:-?\d+:-?\d+:[A-Za-z0-9_]+|a:\d+:-?\d+', f) for f in fields[12:]), 'malformed inventory row')
            equips.append(expected)
        elif kind in ('kevlar-pickup', 'armor-type'):
            require(len(fields) == 2 and 1 <= int(fields[0]) <= 32 and bit(fields[1]) in ((1,) if kind == 'kevlar-pickup' else (0, 1)), 'invalid setup notice')
            notices.append(expected)
        else:
            raise ValueError('unrecognized row kind')
    r = first['round'] if first else last_round
    complete = r in round_markers and r not in excluded_rounds and r in starts and r in ends
    duration = str(ends[r] - starts[r]) if complete else None
    remaining = str(ends[0] - initial_remainder) if r == 0 and 0 in ends and 0 not in excluded_rounds and initial_remainder is not None else None
    require(first is None or all(row['seat'] <= first['seats'] for row in neutrals), 'neutral seat outside declared roster')
    return {'attempt': header[2], 'roundAnalyzed': r, 'freezeDurationSeconds': duration,
            'observedRemainderSeconds': remaining, 'firstCommand': first, 'stopReason': footer[3],
            'nonordinaryRounds': sorted(excluded_rounds),
            'neutralCounts': dict(sorted(Counter(row['seat'] for row in neutrals).items())),
            'preHeaderNeutrals': neutrals, 'equipOrdinals': equips, 'noticeOrdinals': notices}


if __name__ == '__main__':
    try:
        print(json.dumps(analyze(Path(sys.argv[1]).read_text(), Path(sys.argv[1] + '.ok').read_text()), indent=2))
    except (ValueError, InvalidOperation, OSError) as error:
        raise SystemExit(str(error)) from error
