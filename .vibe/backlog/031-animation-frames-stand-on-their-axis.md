---
status: todo
---
# An animation's frames keep one scale and stand on their axis

## Description
The Animation, In-game preview and Special moves stages fit each frame's sprite to the box on its own: a frame with a larger sprite is drawn smaller, and the character jumps about instead of standing on its axis with the frame's offset. The timing can be checked, the movement and the hit boxes cannot. It was so before item 023. A zoom made by hand is lost at the next frame.
🔒 MUST: MUGEN 1.0/1.1 and Ikemen GO: a frame is placed by its sprite's axis plus the frame's own offset, mirrored by its flip.

## Acceptance Criteria
- [ ] One scale for a whole animation: the box holding all its frames, placed on their axis with their offsets, and their collision boxes when shown, fills the stage
- [ ] The axis does not move from frame to frame; a frame's offset and flip do move and mirror it
- [ ] A zoom or a pan made by hand stays until another animation is chosen
- [ ] The exported GIF follows the same rule
