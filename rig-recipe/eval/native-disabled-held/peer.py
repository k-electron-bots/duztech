"""Held protocol core. No native process or listener entry point."""
from hashlib import sha256
import json
from math import isfinite
from pathlib import Path

FIXTURE_SHA = '9dd383e14bf733e650d8432ad8eff2e29d02d5450d49d6ab0738e4463d29d684'


def require(ok, why):
    if not ok:
        raise ValueError(why)


def wire(fixture):
    require(sha256(fixture).hexdigest() == FIXTURE_SHA, 'fixture digest')
    tick, rows = json.loads(fixture)
    require(tick == 0 and len(rows) == 10, 'fixture batch count')
    for i, row in enumerate(rows):
        require(len(row) == 9 and row[:2] == [i//2, i%2+1], 'fixture order')
        require(row[2:4] == [0, 0] and row[6:] == [0, 0, 0], 'not neutral')
    return ('A 0 2\n' + ''.join('C '+' '.join(map(str,row))+'\n' for row in rows)).encode('ascii')


def serve(read, send, capture, attempted, completed, frozen_wire):
    """Sender must return the exact actual byte count; timeout propagates as failure."""
    require(wire(Path(__file__).with_name('first-batch.jsonl').read_bytes()) == frozen_wire, 'wire pin')
    def line():
        s = read(4097)
        if s:
            capture(s)
        require(s.endswith(b'\n') and len(s) <= 4096 and b'\r' not in s, 'line or EOF')
        return s
    def exact(expected):
        require(line() == expected, 'unexpected protocol row')
    def row(tag, seat, count):
        fields = line().split()
        require(len(fields) == count and fields[:2] == [tag, str(seat).encode()], 'row shape or order')
        return fields
    def living(tag, seat, n):
        f = row(tag, seat, n)
        require(f[2:4] == ([b'1', b'1'] if seat == 1 else [b'2', b'1']), 'roster/team/life')
        for index, value in enumerate(f[4:], 4):
            require((tag == b'P' and index >= 22 and value == b'-') or isfinite(float(value)), 'state field')
    def snapshot(tick):
        exact(f'S {tick} 0 {tick} 0 0\n'.encode())
        for seat in (1, 2): living(b'P', seat, 27)
        for seat in (1, 2):
            f = row(b'V', seat, 4)
            require(all(0 <= int(x) <= 15 for x in f[2:]), 'visibility')
    def transmit(data):
        attempted(data)
        n = send(data)
        require(type(n) is int and n == len(data), 'short or unverified send')
        completed(n)
    exact(b'H 2 4 2\n'); snapshot(0)
    transmit(frozen_wire)
    for tick in range(5):
        exact(f'T {tick}\n'.encode())
        for seat in (1, 2): living(b'F', seat, 20)
    snapshot(5)
    transmit(b'STOP\n')
    exact(b'Q 5 peer-stop\n')
    unexpected = read(4097)
    if unexpected: capture(unexpected)
    require(not unexpected, 'trailing bytes')
