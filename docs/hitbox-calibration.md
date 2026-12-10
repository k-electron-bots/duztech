# Hitbox calibration (HITBOX_SET)

Derived from the retail player models on the rig (urban.mdl and terror.mdl - their
21-hitbox tables and skeletons are byte-identical, so one table covers both).
The model files themselves are never committed; this file plus tools/mdl/hitbox.py
(the parser, stdlib-only Python) is the whole derivation record. Judge ruling:
this is the same class as the 1.44 entity extraction - numbers and derivation only.

## Coordinate convention (measured on the rig, not assumed)

- Model space: z=0 at the FEET (root bone Bip01 bind-pose z=38.19; at idle1 frame 0 it evaluates to z=38.32, see docs/hitbox-bone-frame0.md for frame-0 transforms).
- Entity origin sits at hull center: standing origin = feet + 36 (victim pin at
  z=-27.97 on the aim map = floor -64 + 36). To compare with sim/world heights,
  subtract 36 from the model-space z values below when standing.
- Validated against rig captures: a plain 64u diagnostic trace at pitch -15 from
  40u grazes hg=1 (head) at +23.05 above origin, inside the idle head envelope
  (+22.3..+32.7 rel. origin); the -20 line at +19.9 rel. always misses (below the
  envelope bottom). Both match the envelopes below.
- Residual: a measured stomach hit (hg=3) landed at rel z -6.8, ~2.3u below the
  computed stomach envelope bottom (-4.5 rel). Resolve during sim calibration;
  likely aim-blend (sub-animation) variance, not a dims error.

## Which pose the engine actually uses (measured)

A standing bot holding a knife plays sequence 75 (ref_aim_knife, 9-blend) with the
gait sequence 1 (idle1) - captured via DUZPOSE on the rig, not read from the model.
The head/chest/stomach envelopes of ref_aim_knife's center blend and idle1 agree
within ~1u, so the pose convention below is insensitive for those groups. Arm boxes
are pose-sensitive (idle1 has near-T-pose arms; armed aim poses bring them forward).

## Pose convention pin (per judge)

Sim static pose = idle sequence (idle1, 61 frames at 15 fps) FRAME 0, standing.
Ducked: derived from the model, live. The ducked pose is the crouch_aim_* aim cells (seq 16 onehanded, 30 rifle, 73 knife; pose-grid-crouch.ts)
over the gait crouch_idle (gaitsequence 2) frame 0, blended with the float m_flYaw and the pitch byte like the standing path, anchored at the
ducked origin (originHalf 18). The old "not derivable" note was an exporter error: it hardcoded the idle1 gait for the gait half of the pose. The
earlier 1.354 sentences (s5-l1 / s4-l4 fds as a bone displacement) are superseded by the "ducked hitbox blend axis" row: the ducked body's hitboxes
move with the gait blend (the yaw blend swings 53 -> 134 between the captured shot and the probe replay). The frame axis is invariant: the 2-frame
crouch_aim_* sequences decode identically across pev->frame, so the duck intro rows need no schedule, only the ducked flag. Pins:
test/crouch-live-pin.test.ts (old dumped tables as oracle), test/ducked-blend-probe.test.ts (rig probe rows).

## Envelope numbers

Head box (group 1) z envelope across idle1's 61 frames, model space:
[58.35, 68.77] => +22.35..+32.77 above a standing origin. The rig's hull-band
verdicts (up-aimed swings -20..-44 always hull-hit generic; stabs at 24u up-aim
whiff) are consistent: the swing -20..-34 lines pass at +19.9..+21 rel, below the
envelope bottom in EVERY idle frame.

All-group envelopes and frame-0 pins follow. terror.mdl numbers are identical to
urban.mdl and elided.

```
== urban.mdl: 53 bones, 21 hitboxes, 111 sequences
hitbox table (bone-space, engine hitgroup order):
  bone 1  Bip01 Pelvis           group 3 (stomach  ) min (-4.69, -4.44, -6.75) max (4.00, 5.56, 6.75)
  bone 40 Bip01 L Thigh          group 6 (left leg ) min (2.66, -3.69, -3.09) max (18.16, 4.88, 3.31)
  bone 41 Bip01 L Calf           group 6 (left leg ) min (0.38, -3.97, -2.84) max (17.60, 4.00, 2.94)
  bone 42 Bip01 L Foot           group 6 (left leg ) min (0.85, -3.24, -2.64) max (5.73, 8.53, 3.17)
  bone 46 Bip01 R Thigh          group 7 (right leg) min (2.47, -3.69, -3.16) max (18.13, 4.88, 3.38)
  bone 47 Bip01 R Calf           group 7 (right leg) min (0.31, -3.97, -2.84) max (17.60, 3.94, 2.97)
  bone 48 Bip01 R Foot           group 7 (right leg) min (0.85, -3.24, -2.64) max (5.73, 8.53, 3.17)
  bone 3  Bip01 Spine1           group 3 (stomach  ) min (-3.25, -5.50, -5.50) max (4.83, 5.50, 5.50)
  bone 4  Bip01 Spine2           group 2 (chest    ) min (-0.06, -5.53, -7.59) max (8.00, 7.00, 7.59)
  bone 5  Bip01 Spine3           group 2 (chest    ) min (-2.25, -6.81, -6.31) max (6.50, 5.09, 6.31)
  bone 6  Bip01 Neck             group 2 (chest    ) min (-3.11, -1.50, -3.00) max (2.05, 3.50, 3.00)
  bone 7  Bip01 Head             group 1 (head     ) min (-0.33, -4.50, -2.50) max (8.00, 4.50, 2.50)
  bone 9  Bip01 L Clavicle       group 4 (left arm ) min (0.94, -2.88, -4.13) max (5.44, 4.28, 3.50)
  bone 10 Bip01 L UpperArm       group 4 (left arm ) min (-2.16, -2.34, -2.56) max (11.56, 3.41, 2.38)
  bone 11 Bip01 L Forearm        group 4 (left arm ) min (0.59, -1.81, -2.19) max (10.75, 2.84, 2.41)
  bone 12 Bip01 L Hand           group 4 (left arm ) min (-0.13, -1.90, -2.24) max (4.86, 2.08, 2.37)
  bone 23 Bip01 R Clavicle       group 5 (right arm) min (1.38, -2.84, -3.56) max (5.69, 4.31, 4.31)
  bone 24 Bip01 R UpperArm       group 5 (right arm) min (-1.88, -2.47, -2.16) max (11.81, 3.28, 2.81)
  bone 25 Bip01 R Forearm        group 5 (right arm) min (0.44, -1.97, -2.34) max (10.59, 2.72, 2.22)
  bone 26 Bip01 R Hand           group 5 (right arm) min (-0.13, -1.90, -2.24) max (4.86, 2.08, 2.37)
  bone 12 Bip01 L Hand           group 8 (shield   ) min (-16.10, -6.50, -19.00) max (10.60, 1.50, 33.00)
idle1 ALL FRAMES world-space envelopes (model z=0 at FEET; entity origin = feet+36 standing):
  head      x [-2.61, 4.27]  y [-6.70, 4.27]  z [58.35, 68.77]
  chest     x [-7.76, 6.51]  y [-8.01, 6.51]  z [46.66, 58.07]
  stomach   x [-6.99, 5.18]  y [-6.51, 5.18]  z [32.04, 48.15]
  left arm  x [2.20, 3.91]  y [-4.09, 3.91]  z [50.78, 59.35]
  right arm x [-34.88, 4.17]  y [-3.66, 4.17]  z [49.98, 58.87]
  left leg  x [0.38, 4.89]  y [-9.52, 4.89]  z [-0.37, 35.61]
  right leg x [-11.71, 4.59]  y [-9.50, 4.59]  z [-0.40, 35.86]
idle1 frame0 world-space envelopes (model z=0 at FEET; entity origin = feet+36 standing):
  head      x [-2.59, 3.63]  y [-6.70, 3.63]  z [58.65, 68.48]
  chest     x [-7.76, 5.92]  y [-8.01, 5.92]  z [47.00, 57.76]
  stomach   x [-6.99, 4.55]  y [-6.51, 4.55]  z [32.32, 47.88]
  left arm  x [2.20, 3.25]  y [-4.09, 3.25]  z [51.00, 59.10]
  right arm x [-34.88, 3.58]  y [-3.66, 3.58]  z [50.38, 58.57]
  left leg  x [0.38, 3.28]  y [-9.52, 3.28]  z [-0.07, 35.28]
  right leg x [-11.60, 3.77]  y [-8.93, 3.77]  z [0.05, 35.54]
ref_aim_knife center frame0 world-space envelopes (model z=0 at FEET; entity origin = feet+36 standing):
  head      x [-2.96, 4.17]  y [-6.17, 4.17]  z [58.43, 68.26]
  chest     x [-7.97, 6.65]  y [-7.20, 6.65]  z [47.05, 57.63]
  stomach   x [-6.47, 5.04]  y [-6.15, 5.04]  z [32.16, 47.81]
  left arm  x [1.73, 4.01]  y [-3.21, 4.01]  z [50.44, 58.46]
  right arm x [-35.74, 3.57]  y [-3.62, 3.57]  z [50.24, 58.39]
  left leg  x [0.74, 2.95]  y [-9.36, 2.95]  z [-0.49, 34.96]
  right leg x [-11.28, 3.46]  y [-9.72, 3.46]  z [0.14, 35.48]
crouch_aim_knife center frame0 world-space envelopes (model z=0 at FEET; entity origin = feet+36 standing):
  head      x [-3.52, 3.31]  y [-7.04, 3.31]  z [58.85, 68.65]
  chest     x [-7.99, 6.03]  y [-7.53, 6.03]  z [47.14, 58.04]
  stomach   x [-7.04, 5.49]  y [-5.54, 5.49]  z [32.08, 47.70]
  left arm  x [1.40, 3.35]  y [-3.87, 3.35]  z [50.35, 58.31]
  right arm x [-35.92, 2.93]  y [-4.27, 2.93]  z [50.70, 58.85]
  left leg  x [0.40, 4.48]  y [-8.05, 4.48]  z [-0.78, 35.02]
  right leg x [-11.61, 4.25]  y [-8.40, 4.25]  z [-0.16, 34.99]

== terror.mdl: 53 bones, 21 hitboxes, 111 sequences
hitbox table (bone-space, engine hitgroup order):
  bone 1  Bip01 Pelvis           group 3 (stomach  ) min (-4.69, -4.44, -6.75) max (4.00, 5.56, 6.75)
  bone 40 Bip01 L Thigh          group 6 (left leg ) min (2.66, -3.69, -3.09) max (18.16, 4.88, 3.31)
  bone 41 Bip01 L Calf           group 6 (left leg ) min (0.38, -3.97, -2.84) max (17.60, 4.00, 2.94)
  bone 42 Bip01 L Foot           group 6 (left leg ) min (0.85, -3.24, -2.64) max (5.73, 8.53, 3.17)
  bone 46 Bip01 R Thigh          group 7 (right leg) min (2.47, -3.69, -3.16) max (18.13, 4.88, 3.38)
  bone 47 Bip01 R Calf           group 7 (right leg) min (0.31, -3.97, -2.84) max (17.60, 3.94, 2.97)
  bone 48 Bip01 R Foot           group 7 (right leg) min (0.85, -3.24, -2.64) max (5.73, 8.53, 3.17)
  bone 3  Bip01 Spine1           group 3 (stomach  ) min (-3.25, -5.50, -5.50) max (4.83, 5.50, 5.50)
  bone 4  Bip01 Spine2           group 2 (chest    ) min (-0.06, -5.53, -7.59) max (8.00, 7.00, 7.59)
  bone 5  Bip01 Spine3           group 2 (chest    ) min (-2.25, -6.81, -6.31) max (6.50, 5.09, 6.31)
  bone 6  Bip01 Neck             group 2 (chest    ) min (-3.11, -1.50, -3.00) max (2.05, 3.50, 3.00)
  bone 7  Bip01 Head             group 1 (head     ) min (-0.33, -4.50, -2.50) max (8.00, 4.50, 2.50)
  bone 9  Bip01 L Clavicle       group 4 (left arm ) min (0.94, -2.88, -4.13) max (5.44, 4.28, 3.50)
  bone 10 Bip01 L UpperArm       group 4 (left arm ) min (-2.16, -2.34, -2.56) max (11.56, 3.41, 2.38)
  bone 11 Bip01 L Forearm        group 4 (left arm ) min (0.59, -1.81, -2.19) max (10.75, 2.84, 2.41)
  bone 12 Bip01 L Hand           group 4 (left arm ) min (-0.13, -1.90, -2.24) max (4.86, 2.08, 2.37)
  bone 23 Bip01 R Clavicle       group 5 (right arm) min (1.38, -2.84, -3.56) max (5.69, 4.31, 4.31)
  bone 24 Bip01 R UpperArm       group 5 (right arm) min (-1.88, -2.47, -2.16) max (11.81, 3.28, 2.81)
  bone 25 Bip01 R Forearm        group 5 (right arm) min (0.44, -1.97, -2.34) max (10.59, 2.72, 2.22)
  bone 26 Bip01 R Hand           group 5 (right arm) min (-0.13, -1.90, -2.24) max (4.86, 2.08, 2.37)
  bone 12 Bip01 L Hand           group 8 (shield   ) min (-16.10, -6.50, -19.00) max (10.60, 1.50, 33.00)
idle1 ALL FRAMES world-space envelopes (model z=0 at FEET; entity origin = feet+36 standing):
  head      x [-2.61, 4.27]  y [-6.70, 4.27]  z [58.35, 68.77]
  chest     x [-7.76, 6.51]  y [-8.01, 6.51]  z [46.66, 58.07]
  stomach   x [-6.99, 5.18]  y [-6.51, 5.18]  z [32.04, 48.15]
  left arm  x [2.20, 3.91]  y [-4.09, 3.91]  z [50.78, 59.35]
  right arm x [-34.88, 4.17]  y [-3.66, 4.17]  z [49.98, 58.87]
  left leg  x [0.38, 4.89]  y [-9.52, 4.89]  z [-0.37, 35.61]
  right leg x [-11.71, 4.59]  y [-9.50, 4.59]  z [-0.40, 35.86]
idle1 frame0 world-space envelopes (model z=0 at FEET; entity origin = feet+36 standing):
  head      x [-2.59, 3.63]  y [-6.70, 3.63]  z [58.65, 68.48]
  chest     x [-7.76, 5.92]  y [-8.01, 5.92]  z [47.00, 57.76]
  stomach   x [-6.99, 4.55]  y [-6.51, 4.55]  z [32.32, 47.88]
  left arm  x [2.20, 3.25]  y [-4.09, 3.25]  z [51.00, 59.10]
  right arm x [-34.88, 3.58]  y [-3.66, 3.58]  z [50.38, 58.57]
  left leg  x [0.38, 3.28]  y [-9.52, 3.28]  z [-0.07, 35.28]
  right leg x [-11.60, 3.77]  y [-8.93, 3.77]  z [0.05, 35.54]
ref_aim_knife center frame0 world-space envelopes (model z=0 at FEET; entity origin = feet+36 standing):
  head      x [-2.96, 4.17]  y [-6.17, 4.17]  z [58.43, 68.26]
  chest     x [-7.97, 6.65]  y [-7.20, 6.65]  z [47.05, 57.63]
  stomach   x [-6.47, 5.04]  y [-6.15, 5.04]  z [32.16, 47.81]
  left arm  x [1.73, 4.01]  y [-3.21, 4.01]  z [50.44, 58.46]
  right arm x [-35.74, 3.57]  y [-3.62, 3.57]  z [50.24, 58.39]
  left leg  x [0.74, 3.10]  y [-9.28, 3.10]  z [-0.66, 34.96]
  right leg x [-11.27, 3.13]  y [-9.37, 3.13]  z [0.12, 35.48]
crouch_aim_knife center frame0 world-space envelopes (model z=0 at FEET; entity origin = feet+36 standing):
  head      x [-3.52, 3.31]  y [-7.04, 3.31]  z [58.85, 68.65]
  chest     x [-7.99, 6.03]  y [-7.53, 6.03]  z [47.14, 58.04]
  stomach   x [-7.04, 5.49]  y [-5.54, 5.49]  z [32.08, 47.70]
  left arm  x [1.40, 3.35]  y [-3.87, 3.35]  z [50.35, 58.31]
  right arm x [-35.92, 2.93]  y [-4.27, 2.93]  z [50.70, 58.85]
  left leg  x [0.40, 4.48]  y [-8.05, 4.48]  z [-0.78, 35.02]
  right leg x [-11.61, 4.25]  y [-8.40, 4.25]  z [-0.16, 34.99]
```

## Notes for the sim

- 21 hitboxes: 1 head, 3 chest (bones 4,5,6), 2 stomach (bones 1,3), 4 per arm, 3 per
  leg, 1 shield (group 8, only when shield equipped - ignore for the sim).
- Engine traces rays in BONE space (transform the ray by the inverse bone matrix,
  clip against the bone-space box). Bone matrices: pos=value+anim*scale per channel,
  HL AngleQuaternion (roll=angles[0], pitch=angles[1], yaw=angles[2]),
  ConcatTransforms down the parent chain.
- Bone controllers and 9-blend aim weighting are applied by the engine on top; with
  controllers at 0 the pose is the blend center (sub-anim 4).
- Known eval caveat: the right-arm chain in idle1 evaluates asymmetric to the left
  (x reaching -34.9); treat ARM envelopes as provisional until validated against a
  rig graze capture. Head/chest/stomach/legs are validated or near-validated.
- FTRACE_KNIFE exclusion stands per the judge: knife line traces use an engine path
  that differs from plain TraceLine at grazing angles; not reproducible from data.
