---
slug: launch-screen
title: Launch screen
flow: 001
status: designed
source: [file(s) implementing it — filled by /ux:implement]
---

# Launch screen

## Purpose

Load the first character of the session: gather the 4 required files, in any order and any number of drops, before anything else in the app is reachable.

## Layout

Full-frame, on the page background, with one column (36rem at most) centred vertically and horizontally; the column scrolls inside the frame, never the page, when the window is too short. From top to bottom:
- the app name as the page's `<h1>` and one sentence saying what the app does (so a first-time user knows where they are);
- a `<wuik-file-drop-zone directory>`: one large target taking a click (keyboard: Enter/Space) or a dropped folder, with the prompt, the "…or drag and drop" hint and, since kit 0.24, the zone's own "Choose a folder" action. A failed load puts the zone in its error look (`error` attribute, never the green accepted one) with the detail in the status line under it.
- only when the folder holds several `.def` files: a card with the question, a `<wuik-radio-group>` listing the candidates and a primary `<wuik-button>` "Load selected file" (disabled until one is chosen);
- the status line, then a ghost `<wuik-button>` "Choose a different folder" once something was chosen (it calls the zone's `reset()` and `focus()`).

Under the card, one line per section of the viewer (its name, then what it shows once a character is loaded): the page tells a first-time user what they will get, in the same words as the section list.

## States

| State | Trigger | What the user sees | Primary action |
|---|---|---|---|
| Empty | First paint, no files yet | Drop zone + "Select the 4 character files" hint; all 4 slots show "Missing" | Drop or pick files |
| Partial | 1–3 of the 4 files provided (any combination, across any number of drops) | Filled slots show their file name; remaining slots still "Missing"; an ignored/unexpected file shows the existing warning notice | Continue dropping/picking |
| Loading | All 4 slots filled, WASM bridge decoding | Status line shows a loading message; slots stay as filled | Wait |
| Error | A slot's file is missing/conflicting/unreadable/corrupt, or the bridge itself fails | That slot shows its specific error text (existing per-slot error UI); other valid slots are unaffected | Replace only the failing file |
| Success | All 4 files valid and the character loads | Brief "Character loaded: `<name>`" confirmation, then the app transitions to `workspace-shell` on `characteristics-section` | (automatic transition) |

## Interactions

| Element | Action | Result | Feedback (<100 ms) |
|---|---|---|---|
| Drop zone | Drag files over it | Zone shows the existing `--dragging` visual state | Border/background change on dragenter |
| Drop zone | Drop files | Files matched against the 4 required kinds; matched ones fill their slot | Per-slot status updates |
| "Choose Files" picker | Select files | Same matching as drop | Per-slot status updates |
| (automatic) | All 4 slots valid | Character loads via WASM bridge | Loading status, then success confirmation and transition |

## Content

| Key | Text | Notes |
|---|---|---|
| title | "Select the 4 character files (.def, .air, .sff, .cns)" | unchanged from current implementation |
| hint | "…or drag and drop them here" | unchanged |
| slot.missing | "Missing" | unchanged |
| slot.error | (existing per-error-kind text: missing/conflicting/unreadable/corrupt) | unchanged |
| success | "Character loaded: {name}" | unchanged; now also triggers the transition to the workspace, which it didn't before |

## Accessibility

- **Keyboard order:** picker button → (as slots become interactive, none are focusable themselves — status only) — unchanged from today's implementation, already keyboard-operable per `web-ui-kit`'s baseline.
- **Focus after each action:** unaffected by a drop/pick (focus stays where it was); on success, focus moves to the workspace's main heading (`characteristics-section`'s title) once the transition completes, not left on a picker control that no longer exists on screen.
- **Announcements (live regions / screen reader):** the existing status line (`aria-live`-equivalent per current implementation) continues to announce slot fills and errors; add an announcement for the transition itself ("Character loaded, showing Characteristics") so a screen-reader user isn't left wondering why the screen changed.
- **Contrast & targets:** unchanged — already meets `web-ui-kit`'s AA baseline.
- **Motion:** the transition to the workspace should be a simple cross-fade or instant swap, never a scripted animation the user can't skip — no motion tokens exist in the kit yet (inventory known gap), so keep this transition CSS-free (instant) until one does.

## Language and theme (item 033)

A corner of the frame, top right, holds the theme switch (`<wuik-theme-switch>`, short under 640px) and the language selector, the same two controls as the workspace toolbar: both are chosen before a character is open, and both stay once it is.
