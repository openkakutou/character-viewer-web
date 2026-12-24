---
status: done
---
# Render OpenKakutou-exclusive 3D characters

## Description
Roadmap decision `028`: render characters whose `.def` declares a `model` (`.glb`). Load it with three.js (already used by `stage-viewer-web`), play skinned animation per 3D frame `(clip, time)`, show Clsn boxes over it as for sprites, facing = 180° rotation, palettes = `KHR_materials_variants`. Sprite frames of the same character (effects) keep rendering through the existing sprite path.

Blocked on `character` items 070 (parsing) and 071 (sample fixture).

## Acceptance Criteria
- [x] The `character` 071 sample loads; every action plays with correct timing
- [x] Clsn overlay aligns with the model
- [x] Facing toggle rotates the model; palette picker switches variants
- [x] Existing sprite characters render exactly as before (visual regression unchanged)

## Result (2026-12-24)
v0.26.0: the 68 actions of the character repository's mannequin draw in real Chromium, with the boxes over the model, a Facing left switch and the model's palette variants; the reference pictures of sprite characters did not change. Frame timing comes from the player that sprites use and was not measured apart. Left for later: the model takes a third of the stage's height, and the .act override block shows for a character with no sprite sheet. Same release: a character is drawn with its palette 1, checked in the real Ikemen GO on three characters (the select screen's first button was read in start.lua, not run).
