"""One-shot private socket peer to save native fixture replies."""
from pathlib import Path
import socket
import sys

with socket.socket(socket.AF_UNIX) as listener:
    listener.bind(sys.argv[1])
    listener.listen(1)
    listener.settimeout(40)
    dial, _ = listener.accept()
    with dial:
        dial.settimeout(5)
        Path(sys.argv[2]).write_bytes(dial.makefile('rb').read(40000))
