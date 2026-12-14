# 013: Readable third-person facing

Remote avatars already have blocky bodies, but their plain cube heads look the same from any angle. A player should be able to tell front, profile and back without relying on the held item.

Use an original pixel face on the front of a slightly wider square head. Eyes and a brow distinguish front from back; a light front edge wraps onto either side so a profile still shows which way is forward. Keep the existing team and appearance colors. The face points along +X at zero yaw and follows the same interpolated yaw and crouch transform as the avatar. The head remains a single mesh; the face adds no draw call or new asset fetch.

Check the third-person render at front, back and both profiles, including one small on-screen size and a crouched view. Compare the same setup with the previous plain head. Check the client build and tests. No changes to simulation, hit volumes, player collision, movement, snapshots, first-person legs or held-weapon effects. This is independent of the Babylon renderer trial.

Remote grounded movement uses a cosmetic leg swing, driven by distance along the existing drawn horizontal path, not packet count. Both legs pivot at the hip with opposing angles. The stride returns to neutral when still, in air, in water or dead, and resets on spawn or the existing horizontal teleport threshold. Neither the player's root pose nor timing, hit volumes, aiming, first-person legs or networking change. This addresses the rigid-slide look; it does not claim to eliminate remaining jumpiness or improve frame pacing.
