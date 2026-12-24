---
slug: palette-section
title: Palette section
flow: 001
status: designed
source: [file(s) implementing it — filled by /ux:implement]
---

# Palette section

## Purpose

See which `.act` palette files a character references, and preview an uploaded override applied across every sprite/frame.

## Layout

A `<wuik-section-header>` ("Palette", one sentence saying what an override does, with the beginner-mode info icon in its help slot), then two `<wuik-panel>`s:
- the palette files the character names: one sentence with the count, then one `<wuik-button>` per file (monospace). A file found in the folder the user already gave is enabled and one click applies it (the active one is pressed). A file not in the folder, or whose name matches several files in it, is disabled with the reason written under it ("not found in the selected folder", "several files with this name in the folder");
- the workbench: on the left a `<wuik-viewport>` showing the standing sprite (0, 0), else the first sprite of the sheet, recoloured live by the active palette; on the right the actions (a primary "Load palette override (.act)" for a file from outside the folder, a `<wuik-file-button accept=".act">`; a secondary "Reset to character's own palette", disabled until an override is active), the status line, and the active palette's 256 colours as a 16 by 16 grid of swatches in palette-index order (hover title: index and hex). While no override is active the grid is replaced by a line saying each sprite uses its own palette (the WASM bridge does not expose a sprite's own palette, so its colours cannot be listed). Below 640px the preview sits above the controls.

The sprite viewer and animation player pick the same override up (`onPaletteChange`). See `.vibe/decisions/024-palette-page-live-preview-and-folder-palette-files.md`.

## States

| State | Trigger | What the user sees | Primary action |
|---|---|---|---|
| No references | Character references no `.act` files | Existing "references no palette files" message | Still able to upload an override |
| Referenced (metadata only) | Character references one or more `.act` files | File names listed (existing behavior — bytes are never available, only names) | Upload an override to actually preview one |
| Override active | User uploads a valid `.act` | Status shows the override is applied; sprite/animation sections reflect it live | Reset to the character's own palette |
| Invalid upload | Wrong-sized or malformed `.act` | Existing inline error, no crash | Retry with a different file |
| Reset after character switch | `load-character-popup` succeeds | Referenced-files list re-renders for the new character; any active override is cleared, not silently reapplied to the new sprites (states expert requirement) | Continue browsing |

## Interactions

| Element | Action | Result | Feedback (<100 ms) |
|---|---|---|---|
| (all existing controls) | unchanged | unchanged | unchanged |
| Beginner-mode info icon (new) | Hover / focus | Tooltip explains `.act`/palette override | Tooltip appears |

## Content

| Key | Text | Notes |
|---|---|---|
| (all existing content keys) | unchanged | see `src/viewer/palette-picker.ts` |
| tooltip.palette-override | "An external color table (.act file) you upload, applied to every sprite in place of the character's own colors." | beginner mode only |

## Accessibility

- **Keyboard order:** unchanged from current implementation, already keyboard-operable.
- **Focus after each action:** switching into this section moves focus to its heading; uploading a file keeps focus on the upload control, consistent with today.
- **Announcements:** existing status-line announcements unchanged; a character switch that clears an active override should say so explicitly ("Palette override cleared for the new character") so the change isn't silently invisible.
- **Contrast & targets:** unchanged, already AA.
- **Motion:** none.

## The palette the character starts with (item 034)

The palette its `.def` gives first (see decision 030) is applied at the start, shown as the active palette and what Reset returns to; "Using each sprite's own palette" is only for a character that names no palette file.

## Palette in use and the model's variants (item 027)

The status reads "Palette in use: <file>": palette 1 of the `.def` at the start (what Ikemen GO draws first), then the file picked among the `.act` named by the `.def` (one click each) or loaded; Reset goes back to palette 1. For a 3D character, a "Model" part offers its `palN` variants, one click each, and says which one the model is drawn in.

A 3D character with no sprite sheet shows only the model's variants.
