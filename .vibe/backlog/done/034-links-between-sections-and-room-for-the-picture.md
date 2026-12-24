---
status: done
---
# From one section to the other, and room for the picture

## Description
Seen on the captures of item 024: the sections name each other's things without leading to them. A sound says "played by states 200, 400", an animation names its states, a move its sounds, and none can be clicked. Each section opens with a panel of two or three lines (title and explanation) that takes about 80 px from the picture.

## Acceptance Criteria
- [x] A state, an animation, a sound or a sprite named in a section leads to it, and Back returns to where one was
- [x] A move plays its sounds with its animation, at their frame when it is a plain number
- [x] The title and its explanation take one line; the picture is the largest thing at 1440 x 900

## Result (2026-12-24)
v0.25.0, decision 030: a state, an animation, a sound or a sprite named in a section is a link to it, Back returns to it, the address says where one is; a move and an animation play their sounds (a switch, off by default; a sound that depends on a condition is counted and not played); titles on one line; the character's default palette is applied from the start (every sprite was drawn with the sheet's own colours: Blanka (SFA) had black silhouettes), read in Ikemen GO's source and not compared with a run. character v0.36.1. Left: at 1440 px the Animation stage is 13 px less high than before (its row of links); at 390 px the switch is tight beside the frame count.
