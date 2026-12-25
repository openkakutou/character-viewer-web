---
status: done
---
# Checks of the sounds, and a lighter load

## Description
Etna's sound 0,0 cannot be decoded and a state plays it: Checks says nothing. The load still blocks the page 3 to 6 s on a machine four times slower (decision 035); character v0.42.0 has a load without the controllers and the sounds (Dizzy's answer from 3.4 to 0.8 MB).

## Acceptance Criteria
- [x] Checks lists the sounds a state plays that the .snd lacks or that cannot be decoded, with a link to the state's line
- [x] The character is loaded without its controllers and sounds, read when a section needs them; measured before and after

## Result (2026-12-25)
v0.33.0, with web-ui-kit 0.29.5. The sounds a state plays that the .snd lacks, tried on 23 characters. The first section costs 9 to 24 % less CPU; the first opening of Commands or Checks costs 0.25 to 0.6 s more, until the library reads the controllers alone (item 042).
