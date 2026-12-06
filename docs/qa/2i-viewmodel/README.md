# Viewmodel screenshots (#16)

Rendered by headless Chrome (software GL, 1280x720) from the real Vite client in a real hosted
room (Create room -> Join Blue), by `shoot.mjs` (see its header for how to run it: `BASE_URL`,
`OUT`, `CHROME`, `PORT`; the script starts the game server in-process).
Weapons are granted to the local player server-side through the in-process Room (a harness
shortcut, not a gameplay path). Slot switches, the silencer toggle and scope are real key and mouse events; the
state in each log line is read back from the snapshot at capture.

1 USP, 2 USP silenced, 3 USP detached, 4 Glock, 5 M4A1, 6 M4A1 silenced, 7 M4A1 detached, 8 AWP,
9 knife, 10 AWP scoped (viewmodel hidden), 11 M4A1 pressed against a wall (gun drawn over it, no
clipping), 12 dead (viewmodel hidden). `contact-sheet.png` shows all twelve.

Shapes, proportions and placement are INTERPRETATION, not measured (see spec 003 slice 2i).
