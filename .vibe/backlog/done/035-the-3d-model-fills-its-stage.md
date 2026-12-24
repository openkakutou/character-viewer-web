---
status: done
---
# The 3D model fills its stage, at the right speed

## Description
In v0.26.0 a 3D character took a third of the stage's height, its Palette section offered what cannot apply to it, and its actions had not been timed.

## Acceptance Criteria
- [x] The model fills its stage in Animation, In-game preview and Commands, and does not jump from one frame to the next
- [x] Its actions last what the .air says
- [x] The Palette section shows the model's variants only when there is no sprite sheet
- [x] A sprite character never fetches three.js

## Result (2026-12-24)
v0.27.0: the mannequin takes 0.91 of its stage's height (a third before), on one framing for the whole action. Eleven actions timed in a browser under a heavy load last what their .air says, within 3 % (1.3 to 4.7 times too long before, because of multisampling in software WebGL). A sprite character asks for no three.js file (requests recorded).
