---
status: done
---
# Command List Viewer

## Description
A character's .cmd defines its special moves and input motions, but the viewer cannot show them. Add a Commands section listing each command with its input sequence and timing windows, read-only.

## Acceptance Criteria
- [x] User can open a Commands section listing every command name with its input sequence, time and buffer values
- [x] A character without a .cmd shows an explicit empty state, not an error
- [x] Section texts exist in English and French

## Notes
Blocked in practice on character 059 (wire .cmd into Character) shipping and the WASM bump. Use web-ui-kit components from the start (see item 023).

## Result (2026-12-24)
v0.22.0, decision 027: the Special moves section became Commands. Each command with its input drawn (read as Ikemen GO's input.go reads it) and written, its time and buffer, the state it leads to and that state's animation; search by name, motion ("236", "QCF") or state; the commands every character has and the computer's own folded apart (told by their name, a heuristic); Shift-JIS names readable. Read on five characters. Left, item 033: most characters keep their states in files the viewer does not read, so their moves name a state and cannot play it.
