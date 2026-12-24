---
slug: sprite-browser-section
title: Sprite browser section
flow: 001
status: designed
source: [file(s) implementing it — filled by /ux:implement]
---

# Sprite browser section

## Purpose

Browse every sprite in the character's sheet, group by group, with an on-demand decoded preview.

## Layout

A `<wuik-section-header>` ("Sprites (n)", one sentence, the beginner-mode info icon in its help slot), then two columns filling the remaining height: on the left a bordered, independently scrolling list of `<wuik-list-row>`s (a group is an expandable row with a chevron, its sprites indented below it, the selected sprite carries the accent bar); on the right a `<wuik-panel>` whose `<wuik-viewport>` (zoom/pan, fit on selection) takes all the room, with the status line under it ("Select a sprite to preview it." until one is chosen). Below 640px the list sits above the preview, capped at 14rem.

## States

| State | Trigger | What the user sees | Primary action |
|---|---|---|---|
| Success | Character loaded, section selected | Group list (collapsed by default), no sprite selected yet | Expand a group, select a sprite |
| Sprite selected | User picks a sprite | Decoded preview in the canvas, scaled to fit | Pick a different sprite |
| Decoding | Between selection and decode completing | Existing status text; stale selections are discarded via the existing token guard | Wait, or select again (superseding it) |
| Re-entered after another section | User returns via sidebar | The same group stays expanded, the same sprite stays selected — content was hidden, not destroyed, while away | Continue browsing |
| Reset after character switch | `load-character-popup` succeeds | Group list collapses back to default; no sprite selected — an old index has no meaning against new data (states expert requirement) | Browse the new sheet |

## Interactions

| Element | Action | Result | Feedback (<100 ms) |
|---|---|---|---|
| (all existing controls) | unchanged | unchanged | unchanged |

## Content

| Key | Text | Notes |
|---|---|---|
| (all existing content keys) | unchanged | see `src/viewer/sprite-browser.ts` |
| tooltip.group | "Sprites sharing the same group index in the .sff sheet." | beginner mode only, on the group toggle |

## Accessibility

- **Keyboard order:** unchanged from current implementation, already keyboard-operable.
- **Focus after each action:** switching into this section moves focus to its heading; selecting a sprite keeps focus on the sprite control, consistent with today.
- **Announcements:** unchanged.
- **Contrast & targets:** unchanged, already AA.
- **Motion:** none.

## 3D characters (item 027)

A note says what the sheet is: "No sprite sheet" and the model with its clip and variant counts, or, when there are sprites, that they are the effects drawn beside the model. A model that cannot be read says why.
