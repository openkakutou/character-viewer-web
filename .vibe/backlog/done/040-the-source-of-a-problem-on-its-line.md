---
status: done
---
# The source of a problem, on its line

## Description
Checks named what was missing, but the author had to search a file of forty thousand lines for it.

## Acceptance Criteria
- [x] "See the source" on an animation opens the .air on the frame shown
- [x] A missing state opens the ChangeState that names it, a missing animation the state's `anim` line, the line marked

## Result (2026-12-24)
v0.32.0, with character v0.42.0 and web-ui-kit 0.29.4. Seen on Dizzy: the ChangeState to a missing state on line 38865, the anim of state 192 on line 9625, a frame of animation 500 on line 7979. The button makes the animation's stage 22 px shorter.
