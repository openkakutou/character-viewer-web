---
slug: characteristics-section
title: Characteristics section
flow: 001
status: designed
source: [file(s) implementing it — filled by /ux:implement]
---

# Characteristics section

## Purpose

Show the loaded character's identity and overall shape at a glance: name, animation/sprite counts, and its full Statedef list.

## Layout

A `<wuik-section-header>` whose heading is the character's name and whose description is its author (omitted when the `.def` has none), then three `<wuik-panel>`s: the counts (animations, sprites, big numbers over small labels), "States (n)" as a grid of chips (a character can have 100+; the section scrolls, there is no inner scroll box), and "Files" as a two-column list (label, file name in monospace). When beginner mode is on (`preferences-popup`), MUGEN terms this section uses ("Statedef") get an info icon next to the panel heading revealing a short explanation on hover/focus — not inline text, so expert users see no added clutter.

## States

| State | Trigger | What the user sees | Primary action |
|---|---|---|---|
| Success | Character loaded, section selected | Name, Animations/Sprites counts, sorted Statedef list | Switch section or inspect a state number |
| Empty states list | Character has zero Statedefs (edge case) | Existing "no states" message (unchanged) | Switch section |
| Re-entered after another section | User returns via sidebar | Same content, scroll position of the Statedef grid restored if it was scrolled | Continue browsing |
| Reset after character switch | `load-character-popup` succeeds | Content re-renders for the new character; no leftover scroll position from the old one | Continue browsing |

## Interactions

| Element | Action | Result | Feedback (<100 ms) |
|---|---|---|---|
| Beginner-mode info icon (new) | Hover / focus | Tooltip explains the term in plain language | Tooltip appears |

## Content

| Key | Text | Notes |
|---|---|---|
| (all existing content keys) | unchanged | see `src/viewer/characteristics-panel.ts` |
| tooltip.statedef | "A named mode of the character's behavior — standing, an attack, a hit reaction…" | shown only in beginner mode; wording mirrors `.vibe/glossary.md`'s "State" entry |

## Accessibility

- **Keyboard order:** heading → stat cluster (not interactive) → Statedef grid (scrollable region, focusable if it can receive keyboard scroll) → beginner-mode info icons if present, each independently focusable and dismissible with Esc.
- **Focus after each action:** switching into this section from the sidebar moves focus to its heading (per `workspace-shell`).
- **Announcements:** none beyond what already exists; tooltip content is exposed via `aria-describedby` on the info icon, not only on hover, so it's available to screen-reader and keyboard users alike.
- **Contrast & targets:** unchanged, already AA.
- **Motion:** none.

## State files (item 033)

A `<wuik-panel>` "State files" after "Files": one line per state file the `.def` names (`st`, `st0` to `stN`, `stcommon`): `key: file, read`; `not in the folder` (a fact, not an error: the engine's own `common1.cns` is taken from Ikemen GO's `data/` folder); a problem in the danger colour (could not be parsed, could not be read, or two files share the name, none read). One line never hides another. The "States (N)" list holds the states of every file read. See `.vibe/decisions/028-states-of-every-state-file-the-def-names.md`.
