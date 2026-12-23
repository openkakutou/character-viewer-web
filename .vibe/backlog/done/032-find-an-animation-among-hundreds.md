---
status: done
---
# Find an animation among hundreds, and choose the theme

## Description
Left by item 023: the animation list has 219 to 418 entries in a plain select, with no search and no name of what each is (0 standing, 20 walking: MUGEN's reserved numbers could be named). The app is always dark: the kit has a light theme, and no switch shows it.

## Acceptance Criteria
- [x] An animation is found by typing its number or its usual name
- [x] The light theme can be chosen, and the system's preference is followed by default

## Result (2026-12-24)
v0.21.0, decision 026: a list beside the stage, searched by number, usual name (the 81 numbers MUGEN reserves) or state; 57 ms from the key to the filtered list on 411 and 1593 animations (median, machine loaded). The theme follows the system and is remembered. Left: item 033.
