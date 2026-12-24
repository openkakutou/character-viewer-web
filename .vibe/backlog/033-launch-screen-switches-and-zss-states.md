---
status: in_progress
---
# Theme and language on the launch screen; states of .zss characters

## Description
Left by item 032: the launch screen has no theme nor language switch; the toolbar takes three rows at 390 px; a character whose states are in .zss shows no state beside its animations (Akiha: 0 of 1593), the character library giving the states of .cns files only.

Seen by item 025: the viewer reads the `cns` file of the `.def` only, not `st`, `st0` to `st9` nor `stcommon`; the moves of Takuma, DivineKFM and Akiha lead to a state "not in the files read".

## Acceptance Criteria
- [ ] The states of every state file the `.def` names are read, as Ikemen GO reads them, and the moves of Takuma and DivineKFM play
- [ ] Theme and language are chosen before a character is open
- [ ] The toolbar takes two rows at 390 px
- [ ] A .zss character's animations name their states, once the library gives them
