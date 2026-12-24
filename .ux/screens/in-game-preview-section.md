---
slug: in-game-preview-section
title: In-game preview section (coming soon)
flow: 001
status: designed
source: [file(s) implementing it — filled by /ux:implement]
---

# In-game preview section (coming soon)

## Purpose

Give the "in-game preview" mode described in the README's planned scope a real, reachable entry point in the workspace now, even though the mode itself (trigger animations/special moves live) isn't built yet — so the app's full intended shape is visible rather than hidden.

## Layout

Note: the section has been built since this spec was written (items 008 and 009), so the "coming soon" states and content below are stale; only this layout describes what ships.

A `<wuik-section-header>` ("In-game preview", one sentence: click an animation to play it in a loop, click again to stop), then two columns filling the remaining height: a bordered, independently scrolling list of `<wuik-list-row>`s, one per animation (the playing one is `selected`, with the accent bar), and a `<wuik-panel>` holding the "Now playing" line, the stage (a `<wuik-viewport>` showing one box for the whole animation, fitted once per animation, with the axis mark; same rule as the Animation section) and its status. Below 640px the list sits above the stage, capped at 14rem. "Special moves" has the same layout, with one row per state and a muted "no animation" tag at the end of the rows that have none.

## States

| State | Trigger | What the user sees | Primary action |
|---|---|---|---|
| Coming soon (only state) | User selects "In-game preview" in the sidebar | A short explanation of what this mode will do (trigger animations live, one-click special moves) and that it isn't built yet | Switch to another section |

## Interactions

| Element | Action | Result | Feedback (<100 ms) |
|---|---|---|---|
| (none beyond sidebar navigation) | — | — | — |

## Content

| Key | Text | Notes |
|---|---|---|
| title | "In-game preview" | matches the sidebar label |
| body | "Trigger animations live and execute special moves with a single click — this mode isn't built yet." | mirrors the README's planned-scope wording |

## Accessibility

- **Keyboard order:** heading → body text (not interactive).
- **Focus after each action:** switching into this section moves focus to its heading, same as every other section — it's a real destination, not a dead end.
- **Announcements:** none beyond the section switch itself.
- **Contrast & targets:** meets the existing `web-ui-kit` AA baseline via reused tokens.
- **Motion:** none.

## What a creator checks

The same switch, Step and frame counter as Commands, and the timing line under the animation's name.
