---
status: done
---
# Sound browser with playback

## Description
character-editor lists and plays a character's sounds (item 017) via snd. The viewer, whose role is to inspect everything about a character, should offer the same read-only browsing and preview.

## Acceptance Criteria
- [x] Sounds listed by group/number with playback
- [x] Undecodable sounds listed with the reason
- [x] Reuses the same snd WASM build as the editor

## Result (2026-12-24)
v0.24.0, decision 029: the sounds listed by group and number from the file's own table, decoded at the click by the editor's snd module (v0.7.2), with the states that play each one, .cns and .zss; from a move or a state, its sounds. Twelve characters, 1662 sounds, two undecodable (their chunk is cut). A sound played through an expression is credited to no state (361 of Akiha's 409). The 122 MB file of Piccolo Z2 adds no task over 100 ms at the opening.
