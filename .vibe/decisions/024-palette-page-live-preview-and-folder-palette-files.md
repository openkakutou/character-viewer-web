---
date: 2026-12-23
status: accepted
---
# Palette page: live preview, swatches only for an override, palette files taken from the loaded folder

**Context:** Item 023's second round. The Palette page changed colours without showing a character, and listed the palette files the `.def` names as text, although the user had already given the folder that holds them.

**Decision:**
- The page shows its own preview: sprite (0, 0), else the first sprite of the sheet, in a `<wuik-viewport>`, decoded through the same `resolveSpritePixels` path as the other sections with the active override. A newer decode discards an older one.
- The 256 swatches come from the active `.act` bytes only. A `.act` stores its triplets in reverse index order (the first triplet is index 255) and index 0 is the transparent key; both checked in `sff/palette.go` (`DecodeExternalPalette`). The WASM bridge does not return a sprite's own palette and we do not change it, so with no override the grid is replaced by a sentence saying so, rather than a guess (for instance the distinct colours of one decoded sprite, which would not be the palette).
- The folder's files travel with the character: `onLoaded` now carries the gathered files as a third argument, `renderWorkspaceShell` takes them as an option, and the palette picker resolves each named file with the existing `resolveReferencedFile` (basename, exact then case-insensitive, several matches is ambiguous). A found file is a button applying it through the same read, probe-validate, apply path as an upload; a missing or ambiguous one is disabled with the reason written beside it, not only in a tooltip. The upload button stays for a file from outside the folder.

**Reason:** the folder is already in memory (Files are read lazily, so keeping the list costs nothing), the resolution rule already exists and is tested, and applying through the upload path keeps one validation route.

**Rejected:** exposing the sprite's own palette by extending the WASM bridge (out of scope, the bridge is not to change in this item); listing distinct colours of the preview sprite as "the palette" (misleading); a separate "folder palettes" panel (the named files and the folder's files are the same list).
