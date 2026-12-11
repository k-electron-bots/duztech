"""Offline controls; no native capture, binary install or HLDS invocation."""
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
E = HERE / 'evidence'
D = E / 'depot-host-v3'
V3_HEADER, V4_HEADER = b'H 2 3 2\n', b'H 2 4 2\n'
source = (D / 'native.trace.txt').read_bytes()
assert source.startswith(V3_HEADER)
retagged = V4_HEADER + source[len(V3_HEADER):]
with tempfile.TemporaryDirectory() as tmp:
    candidate = Path(tmp) / 'synthetic-v4.trace.txt'
    candidate.write_bytes(retagged)
    for reference in [E / 'two-seat-r1.trace.txt', E / 'two-seat-r2.trace.txt', D / 'native.trace.txt']:
        argv = [sys.executable, str(HERE / 'compare-v4-preflight.py'), str(reference), str(candidate),
                '--commands', str(E / 'two-seat.commands.jsonl'), str(D / 'commands.jsonl')]
        out = subprocess.check_output(argv, text=True)
        print(f'{reference.relative_to(E)}: {out.strip()}')
    for old, new in [(b'F 1 1 1 -2499.98999', b'F 1 1 1 -2499.989990'), (b'V 1 0 7', b'V 1 0 6')]:
        assert old in retagged
        candidate.write_bytes(retagged.replace(old, new, 1))
        out = subprocess.run(argv, text=True, capture_output=True)
        assert out.returncode == 1 and f', {old[:1].decode()}: raw row mismatch' in out.stderr, out
        print(out.stderr.strip())
