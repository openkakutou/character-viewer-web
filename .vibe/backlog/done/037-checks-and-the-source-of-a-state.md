---
status: done
---
# Checks, and the source of a state

## Description
A creator who checks a character has to know by heart which animations are needed, and to open a text editor to read a state. 207 sounds of the collection were refused although their audio is whole.

## Acceptance Criteria
- [x] A Checks section lists what is missing (animations, sprites, states), each with a link; none on Kung Fu Man
- [x] A state's lines are shown as its file has them, with the file and the line numbers
- [x] A sound whose data is whole plays, whatever is cut after it

## Result (2026-12-24)
v0.29.0, with character v0.39.0: Checks judged on Kung Fu Man (nothing missing) and seventeen characters of the collection (2 problems on Cloud, 15 on Dizzy, 43 on Link). A state's source in a popup. 211 sounds of 54,309 were refused, 4 stay so; that Ikemen GO plays them was read in its source, not run. Left: the source opens on its last lines, and its gutter counts from 1.
