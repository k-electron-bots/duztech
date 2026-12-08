"""Generate session v1: ~60 s of scripted play for the reference-dll-vs-sim session differential.
Row format: forward,side,up,buttons,pitch,yaw,msec,select,seed
buttons: 1 attack, 2 jump, 4 duck, 2048 attack2 (scope), 8192 reload
select: 0 none, 1 knife, 2 ak47 (hook SelectItem by name). Loadout: DUZ_GIVE=weapon_ak47.
The bot starts teleported to (-2368,-416,300): the session opens with a 328-unit fall (fall damage),
then lands on the spawnsA plateau and plays there.
"""
rows = []

def add(n, f=0, s=0, u=0, b=0, p=0, y=0, sel=0):
    for _ in range(n):
        rows.append(f"{f},{s},{u},{b},{p},{y},10,{sel},0")

add(120)                       # opening fall (~90 frames) + settle
add(200, f=400, y=0)           # run forward 2 s
add(100, s=400, y=20)          # strafe right, gentle curve
for _ in range(6):             # bunny hops
    add(1, f=400, b=2)
    add(17, f=400)
add(30, b=4)                   # duck
add(40, f=200, b=4)            # duck-walk
add(10, b=4)
add(20)                        # unduck
add(100, f=400, s=-400, y=135) # diagonal into whatever is there (wall slide attempt)
for _ in range(5):             # AK bursts: 8 frames fire, 12 pause
    add(8, b=1)
    add(12)
add(1, b=8192)                 # reload
add(260)                       # full reload window (2.45 s)
add(1, sel=1)                  # knife
add(100, f=400)
add(1, sel=2)                  # back to AK
add(110)                       # deploy
add(50, s=-400, y=-60)         # strafe left
for _ in range(3):             # more hops with turning
    add(1, f=400, b=2, y=-60)
    add(25, f=400, y=-45)
# (AWP moved to a separate fixture: the sim keys guns by slot, one primary per slot, like stock CS.)
add(200, f=400, y=250)         # long run, sweeping
for _ in range(5):             # jump string
    add(1, f=400, b=2, y=250)
    add(19, f=400, y=250)
for _ in range(4):             # more bursts
    add(6, b=1)
    add(14)
add(1, b=8192)                 # reload
add(255)
# 15 s of varied exploration: yaw sweeps, jumps, duck-jumps, direction changes
yaw = 0
for seg in range(15):
    yaw = (yaw + 70) % 360
    add(40, f=400, y=yaw)
    add(1, f=400, b=2, y=yaw)
    add(19, f=400, y=yaw)
    add(20, f=400, s=400 if seg % 2 else -400, y=(yaw + 30) % 360)
    add(10, b=4, y=yaw)
    add(10, y=yaw)
add(1, sel=1)                  # knife out
add(200, f=400, y=180)         # knife run
add(1, sel=2)
add(120)
for _ in range(4):             # closing bursts
    add(6, b=1)
    add(14)
while len(rows) < 6000:
    add(50, f=400, y=(yaw + 45) % 360)
rows = rows[:6000]
open('/tmp/in-session.csv', 'w').write('\n'.join(rows) + '\n')
print(len(rows), 'rows')
