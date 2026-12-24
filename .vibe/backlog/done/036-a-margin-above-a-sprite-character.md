---
status: done
---
# A margin above a sprite character

## Description
In Animation at 1440 px the top of a character (Kung Fu Man's hair) touches the edge of its stage: the box has a margin around the axis only. The GIF export uses the same box.

## Acceptance Criteria
- [x] The character has a margin on every side of the stage; the exported GIF keeps its size

## Result (2026-12-24)
v0.28.0: 8 units of margin around the character on its stage; the GIF is unchanged. Same release: a move's startup, active parts and recovery (from the attack boxes of its animation), its damage and flags (from its first HitDef, Ikemen GO's defaults said), the boxes and a step in Commands and In-game preview. Twenty characters of the collection opened in real Chromium: two did not load whole (a file name that exists in two folders), corrected; two backup folders miss their files and say so.
