---
status: done
---
# Theme and language on the launch screen; states of .zss characters

## Description
Left by item 032: the launch screen has no theme nor language switch; the toolbar takes three rows at 390 px; a character whose states are in .zss shows no state beside its animations (Akiha: 0 of 1593), the character library giving the states of .cns files only.

Seen by item 025: the viewer reads the `cns` file of the `.def` only, not `st`, `st0` to `st9` nor `stcommon`; the moves of Takuma, DivineKFM and Akiha lead to a state "not in the files read".

## Acceptance Criteria
- [x] The states of every state file the `.def` names are read, as Ikemen GO reads them, and the moves of Takuma and DivineKFM play
- [x] Theme and language are chosen before a character is open
- [x] The toolbar takes two rows at 390 px
- [x] A .zss character's animations name their states, once the library gives them

## Result (2026-12-24)
v0.23.0, decision 028: every state file the `.def` names is read (st, st0 and on, cns, stcommon, `.zss` as well), one line each in Characteristics when one is missing or cannot be read. On ten characters of the collection, the moves that play their animation go from 143 to 249 of 622 (Takuma 3 to 40 of 58). Akiha's animations name their states (127 of them), but none of its moves leads to a state: its script goes through input buffers of its own (`Map(input_buffer_...)`), as most of DivineKFM's do; reading them would take running the script. The launch screen has the theme and the language; two rows of toolbar at 390 px; web-ui-kit 0.25 in place of the app's copies.
