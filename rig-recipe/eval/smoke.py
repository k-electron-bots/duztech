"""One game-only HLDS transport/full-round check, without claiming policy results."""
import argparse
import json
import math
from pathlib import Path
import socket

p = argparse.ArgumentParser()
p.add_argument('socket', type=Path)
p.add_argument('output', type=Path)
p.add_argument('--replay', type=Path)
a = p.parse_args()
replay = iter(a.replay.open()) if a.replay else None
with socket.socket(socket.AF_UNIX) as listener:
    listener.bind(str(a.socket))
    listener.listen(1)
    listener.settimeout(50)
    conn, _ = listener.accept()
    with conn, conn.makefile('r') as incoming, a.output.open('x') as transcript, a.output.with_suffix('.commands.jsonl').open('x') as commands:
        conn.settimeout(4)
        header = incoming.readline()
        assert header == 'H 2 4 2\n', header
        transcript.write(header)
        tick = -5
        while True:
            line = incoming.readline()
            if not line:
                raise RuntimeError('HLDS disconnected without terminal frame')
            transcript.write(line)
            tag, *fields = line.split()
            if tag == 'Q':
                print(line.strip())
                break
            if tag != 'S':
                continue
            new_tick, frozen, live, outcome, events = map(int, fields)
            assert new_tick == tick + 5 or (outcome and tick < new_tick <= tick + 5)
            tick = new_tick
            players = [incoming.readline(), incoming.readline()]
            assert [x.split()[:2] for x in players] == [['P', '1'], ['P', '2']]
            views = [incoming.readline(), incoming.readline()]
            transcript.writelines(players + views)
            for _ in range(events):
                transcript.write(incoming.readline())
            if outcome:
                print(f'round outcome={outcome} tick={tick}, live={live}')
                continue
            if replay is not None:
                record = next(replay, None)
                if not record:
                    conn.sendall(b'STOP\n')
                    continue
                incoming_tick, rows = json.loads(record)
                assert tick == incoming_tick
            else:
                s, target = (line.split() for line in players)
                dx,dy,dz = [float(target[j])-float(s[j]) for j in (4,5,6)]
                yaw = math.degrees(math.atan2(dy, dx))
                pitch = -math.degrees(math.atan2(dz+4, math.hypot(dx,dy)))
                # Alternate attack and release to smoke-test semi-auto input. No motion or health pins.
                visible = int(views[0].split()[3]) & 7
                fire = int(not frozen and visible and tick // 5 % 2 == 0)
                scan = not visible and not frozen
                fwd = 0.55 if scan else 0
                side = 0.8 if scan and tick // 200 % 2 == 0 else -0.8 if scan else 0
                reload = int(s[16]) < 2
                rows = [(step,seat,fwd if seat==1 else 0,side if seat==1 else 0,pitch if seat==1 else 0,yaw if seat==1 else float(target[10]),(fire | (8192 if reload and step == 0 else 0)) if seat==1 else 0,0,0)
                        for step in range(5) for seat in (1,2)]
            if tick >= 2500:
                conn.sendall(b'STOP\n')
                continue
            commands.write(json.dumps([tick, rows], separators=(',', ':'))+'\n')
            conn.sendall((f'A {tick} 2\n'+''.join('C '+' '.join(map(str,row))+'\n' for row in rows)).encode())
