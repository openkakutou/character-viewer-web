---
slug: sounds-section
title: Sounds section
flow: 001
status: implemented
source: [src/sounds/sound-browser.ts, src/sounds/snd-file.ts, src/sounds/sound-decoder.ts]
---

# Sounds section

## Purpose

Hear and inspect what a character's `.snd` holds: every sound by group and number, with its format and length, and which states play it. Read only. See `.vibe/decisions/029-sounds-section-lists-from-the-snd-table-and-decodes-at-the-click.md`.

## Layout

A `<wuik-section-header>` ("Sounds", one sentence), then two columns (stacked under 640px, the list capped at 14rem):

- Left: a search field ("Find a sound", the kit's search input), a count ("Sounds: 524, 2 cannot be decoded"), a note when there is no sound to list, then the groups of rows in a scrolling box. A group header is "Group 5 (12)" (a heading of level 3, opening and closing; the first group is open). A row is the sound's "group, sample" and, under it, its format and length (or why it cannot be decoded, in the error colour) and the states that play it ("States 200, 210", or "No state plays it").
- Right: a `<wuik-panel>`: the sound's name, its format or the reason, "Played by states …" (or "No state of this character plays this sound."), a Play/Stop button, the volume slider and a status line ("Decoding…", "Playing 5, 0", "5, 0 cannot be played: …").

## States

| State | What the user sees |
|---|---|
| No sound file named | "This character has no sound file." |
| Named, not in the folder, or two files share the name | The note says which; nothing is read |
| Reading | "Reading x.snd…" |
| Not a `.snd`, or too short | "The sound file x.snd could not be read: …" (not the empty state) |
| A `.snd` that holds no sound | "x.snd holds no sound." |
| Listed | Groups and rows; nothing decoded yet |
| A sound chosen | Its row marked, the right panel filled, decoded and played at once |
| A sound snd refuses | Its row in the error colour with the reason, nothing plays |

## Interactions

- A click, Enter on a row or in the search field plays the sound (starting one stops the one that plays); Escape, the Stop button or leaving the section stops it.
- The list is one tab stop (arrows, Home, End, type-ahead on the group); Down from the search field reaches the first match.
- Search: every word typed must start the group, the sample, a state number that plays the sound, "state", "unused", "undecodable" or a word of the reason.
- The volume (0 to 100) is kept in `localStorage`.

## Links and progress (item 034)

"Played by states …" names the states as links to Commands. The reading of a large `.snd` shows a progress bar (by pieces), and a reason with nothing to list is a `<wuik-empty-state>` with the reason as its text.
