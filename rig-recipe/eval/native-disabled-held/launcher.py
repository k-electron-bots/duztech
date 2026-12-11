"""Held launcher contract. Builds exact operations as data; has no exec entry point."""
from hashlib import sha256
from pathlib import Path

IMAGE = '/isolated/hlds'
PROFILE = '/isolated/profile'
OUTPUT = '/control'
LOADER = '/runtime/lib32/ld-linux.so.2'
LIBS = '/runtime/lib32:/runtime/usr/lib32:/runtime/usr/lib/gcc/x86_64-linux-gnu/11/32'
A = '30456a55b07fa3c69701fa76e4863ae27d245e80b54939225409829416f3a0c1'
B = '961a3a303ba09f36d5ade320e536fb929851dc4919ee835a7f4e1bb5954c3208'
REQUIRED_GATES = {'host-image-library-loader-peer-auditor-pin', 'private-loopback-only',
                  'read-only-inputs-all-aliases', 'fd-and-writable-root-audit',
                  'true-child-exit-and-watchdog', 'unconditional-native-no-placement',
                  'unused-output-and-no-other-hlds', 'independent-launch-approval'}
STDIN = (b'bot_enable 1\nbot_quota 0\nmp_limitteams 0\nmp_autoteambalance 0\n'
         b'bot_add_t Duz1\nbot_add_ct Duz2\nsv_restartround 1\n')


def proposal(role, observed_dll, gates, prior_a=None):
    if role not in ('A', 'B') or observed_dll != (A if role == 'A' else B):
        raise ValueError('unknown role or DLL drift')
    if set(gates) != REQUIRED_GATES or any(value is not True for value in gates.values()):
        raise ValueError('missing independently grounded runner gates')
    if role == 'B' and prior_a != 'INDEPENDENT_A_ACCEPTED':
        raise ValueError('reference first')
    return {
        'role': role, 'dllSha256': observed_dll, 'cwd': IMAGE,
        'argv': ['/usr/bin/nice', LOADER, IMAGE+'/hlds_linux', '-game', 'cstrike', '+ip',
                 '127.0.0.1', '+port', '27116', '+maxplayers', '2', '+sv_lan', '1',
                 '+mp_freezetime', '0', '+clockwindow', '1000', '+map', 'aim_duztec',
                 '-norestart', '-nomaster', '-console'],
        'execEnv': {'PATH':'/usr/bin:/bin', 'LANG':'C', 'LC_ALL':'C', 'TZ':'UTC', 'HOME':PROFILE,
                    'LD_LIBRARY_PATH':IMAGE+':'+LIBS, 'DUZ_EVAL_SOCKET':OUTPUT+'/eval.sock',
                    'DUZ_EVAL_SEATS':'2', 'DUZ_EVAL_TRACE':'1'},
        'wallLimitSeconds':58, 'startupStdinDelaySeconds':18, 'stdinBytesHex':STDIN.hex(),
        'stdinPolicy':'one write only; hold open thereafter until child exits; never send quit',
        'stopPolicy':'drain Q then EOF; independently collect true peer and engine waits',
        'wireSha256':'5da4f6c4419cf72744ade13bedf464d82ec25b60c04412d83e9c1b448785157d',
    }


def pins(root, role):
    manifest = Path(__file__).with_name('runtime.sha256').read_text().splitlines()
    for line in manifest:
        digest, name = line.split(maxsplit=1)
        if name == 'cstrike/dlls/cs.so' and role == 'B': digest = B
        if sha256((root/name).read_bytes()).hexdigest() != digest:
            raise ValueError(f'pin mismatch: {name}')
