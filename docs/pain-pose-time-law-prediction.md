# Flinch time law: predictions for 20 ms and 25 ms cells (written before any capture)

Rule (judge, Dec 7 9:00 PM; INFERRED from the 10, 40 and 50 ms logs, not the source): the victim shows the flinch sequence from the hit tick.
Frame 0 at the hit tick T and the next command, then +min(255, 255 * 30 * dt) per command, back to seq 19 the command after 255 is reached.
frames = 2 + ceil(1 / (30 * dt)); hold ticks (10 ms) = (frames - 1) * round(msec / 10) + 1.

## 20 ms cell (dt = 0.02)
- step = min(255, 255 * 30 * 0.02 = 153) = 153.
- frames = 2 + ceil(1 / 0.6) = 4 commands in the flinch sequence.
- Per command: T frame 0, T+20 ms frame 0, T+40 ms frame 153, T+60 ms frame 255, T+80 ms seq 19.
- Hold ticks (10 ms): 7. A shot traced at T+20, T+40 and T+60 ms sees the flinch pose; a shot at T+80 ms sees seq 19.

## 25 ms cell (dt = 0.025)
- step = min(255, 255 * 30 * 0.025 = 191.25) = 191.25.
- frames = 2 + ceil(1 / 0.75) = 4 commands.
- Per command: T frame 0, T+25 frame 0, T+50 frame 191.25, T+75 frame 255, T+100 ms seq 19.
- Hold ticks (10 ms): 3 * round(2.5) + 1 = 10. (25 ms is not a multiple of the 10 ms tick; the rig engine frame time is real-time driven, so frame values and tick alignment can differ from nominal; that is part of what the cell tests.)

Registered before the cells exist. A miss on frames or on the tick the sequence returns to 19 refutes the rule as written.
