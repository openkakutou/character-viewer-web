---
slug: animation-player-section
title: Animation player section
flow: 001
status: designed
source: [file(s) implementing it — filled by /ux:implement]
---

# Animation player section

## Purpose

Play back a chosen animation frame by frame, with playback controls, looping, and an optional collision-box overlay.

## Layout

A `<wuik-section-header>` ("Animation", one sentence) with the two GIF exports as `<wuik-button>`s in its actions slot and their status line under them; then one `<wuik-panel>`: the searchable animation list on the left (search field, count, groups of rows: usual names by theme, other numbers by the hundred, states shown when the data says; see `.vibe/decisions/026-animation-list-names-groups-and-theme.md`; stacked above the stage under 640px) and on the right a controls row (a primary Play/Pause `<wuik-button>`, Step, then the Loop and Show collision boxes `<wuik-switch>`es, the frame counter pushed to the right edge) above a stage that takes all the remaining height (a `<wuik-viewport>`, like the sprite browser; the user can zoom and pan), and the preview status under it. The canvas is one box for the whole animation (the union of every frame placed on its sprite axis with the frame's offset and flip, plus the collision boxes while shown, plus room for the axis mark), with a fixed origin: the character keeps one scale and stands on its axis, and the viewport is fitted once, when the animation is chosen or the collision boxes are shown or hidden, never per frame, so a zoom or pan made by hand stays until another animation is chosen. A small cross and a faint ground line mark the origin (not in the exported GIF). See `.vibe/decisions/025-animation-box-placement-from-ikemen-go.md`. The behavioural requirement stands: playback must auto-pause when the user navigates to a different sidebar section, since content is hidden rather than destroyed (workspace-shell) and a self-rescheduling `setTimeout` chain would otherwise keep decoding frames for a canvas nobody is looking at.

## States

| State | Trigger | What the user sees | Primary action |
|---|---|---|---|
| Success, nothing selected | Character loaded, section selected | Animation picker, no animation chosen yet | Pick an animation |
| Playing | User presses Play | Frames advance per their own timing, frame counter updates | Pause, step, or navigate away |
| Auto-paused (new) | User navigates to another sidebar section while playing | Playback stops exactly at the current frame; no further decode work happens off-screen | Return to this section to resume manually (not automatic — resuming isn't assumed) |
| Paused | User presses Pause, or returns from Auto-paused | Current frame held, controls show paused state | Play, step, or navigate away |
| Re-entered after another section | User returns via sidebar | Selected animation, frame position, loop toggle, and collision-overlay toggle are all exactly as left | Resume playback manually if desired |
| Reset after character switch | `load-character-popup` succeeds | No animation selected — an old animation number has no meaning against new data (states expert requirement) | Pick an animation from the new character |

## Interactions

| Element | Action | Result | Feedback (<100 ms) |
|---|---|---|---|
| (all existing controls) | unchanged | unchanged | unchanged |
| (implicit) | Navigate to a different sidebar section while playing | Playback pauses | Controls reflect paused state next time this section is viewed |

## Content

| Key | Text | Notes |
|---|---|---|
| (all existing content keys) | unchanged | see `src/viewer/animation-player.ts` |
| tooltip.clsn | "Attack (red) and vulnerability (blue) collision boxes for the current frame." | beginner mode only, next to the "Show collision boxes" toggle |

## Accessibility

- **Keyboard order:** unchanged from current implementation, already keyboard-operable.
- **Focus after each action:** switching into this section moves focus to its heading; auto-pause on navigating away doesn't move focus (the user is already moving focus themselves by clicking another section).
- **Announcements:** an auto-pause triggered by navigation doesn't need its own announcement (the user caused it by leaving); returning to a paused animation should make the paused state clear from the controls' own labelling, already true today.
- **Contrast & targets:** unchanged, already AA.
- **Motion:** the collision-box overlay and frame advance are the app's actual subject matter, not decorative motion — unaffected by the "no motion tokens" gap noted elsewhere.

## Links, sounds and header (item 034)

The header is the title and a "?" hint on one line; the GIF exports sit with the player's controls. Under the player: "Played by states 200, 210" (links to Commands) and "Sprite of this frame: 0, 5" (a link to Sprites), repainted at each frame. The same "Play its sounds" switch as Commands, off at the start, plays the sounds of the states that play the animation.

## 3D characters (item 027)

For a character whose `.def` has a `model`, a frame is the model in a pose (a glTF clip at a tick), drawn in the same stage: collision boxes hang from the model's axis (the floor line under the feet), a "Facing left" switch turns the model around (boxes mirrored), and the palette variant chosen in the Palette section dresses it. The first 3D frame loads the 3D library; a sprite character never does. See decision 031.

The 3D stage is framed on the whole action (every pose, the axis, the boxes when shown) and drawn sharp at the stage's size, with the axis cross and floor line as for sprites; In-game preview and Commands frame the same way (decision 031).

An "Onion skin" switch (sprites; off) draws the frame before (red) and after (blue) behind the one shown. "See the source" after the states that play the animation opens the lines of those states (decision 033).
