---
slug: commands-section
title: Commands section
flow: 001
status: implemented
source: [src/game-mode/command-list.ts, src/viewer/command-input.ts, src/viewer/command-moves.ts]
---

# Commands section

## Purpose

Show what a character's command file defines, so that someone sees how each move is input and what it looks like: the name, the input drawn as arrows and buttons and as written in the file, its time and buffer, the state it leads to, and that state's animation played on the section's one stage. It is the old Special moves section grown (decision `.vibe/decisions/027-commands-section-grown-from-special-moves.md`): every state can still be played from the last group.

## Layout

A `<wuik-section-header>` ("Commands", one sentence), then two columns (stacked under 640px, the list capped at 14rem):

- Left: a search field ("Find a command"), a count, a note when the character has no command file or it gave no command, a note when the file remaps buttons, a folded "How to read an input" legend (the signs `, + | ~ / $ * > N`, facing right), then the groups of rows in a scrolling box: **Moves** (open), **Common to every character** (holds, recovery, double taps; folded), **Computer's own** (no input; folded), **All states** (folded; item 009's list). A move's row: its name, its first input drawn, and, muted, how many inputs and which states.
- Right: a `<wuik-panel>` with, for the chosen move, its name, each of its inputs drawn and as written with its time and buffer, and "Leads to" with one button per state (the first with an animation plays at once); then the "now playing" line, the stage (a `<wuik-viewport>`) and its status.

## States

| State | What the user sees |
|---|---|
| Nothing chosen | "Select a command or a state to see it play.", an empty stage |
| A move chosen | Its detail, the animation of its first playable state looping on the stage |
| A move leading to a state with no animation, or one the files read do not define | The state named with "(no animation)" or "(not in the files read)", a status line, an empty stage |
| A move leading to no state in the data | "Leads to no state in the data." and "The data names no state this command leads to." |
| Chosen again | Playback stops on the last frame (same as a state) |
| No command file / none found / unreadable | A note in the left column; the state group still works |
| No command and no state | "No commands or states found." |
| Searching | Groups without a match are hidden, the others open; the count reads "Commands: 3 of 36" |

## Interactions

- Search: every word typed must match: the start of a word of the name, the start of a state number or the word "state", the usual name of a motion (QCF, QCB, DP, RDP, HCF, HCB), or digits found in the directions as numpad digits facing right ("236"). Down arrow from the field goes to the first match, Enter chooses it.
- The list is one tab stop (arrows, Home, End, type-ahead on names), starting on the chosen row. Tab then goes on to the "Leads to" buttons and the stage.

## Accessibility

An input's drawing is decoration: its label is the input as written in the file. Signs are small text beside their key, explained by the legend. Focus rings are the kit's.

## Sounds with the move (item 034)

A "Play its sounds" switch (off at the start) in the preview panel, shown when the character has sounds: with it on, the move plays the sounds its `PlaySnd` puts at a plain time or frame of the state, at the Sounds section's volume. A line under the switch says how many sounds depend on a condition or an expression and are not played. The state and sound names of the panel are links (see the shell).

## What a creator checks (item after 034)

Under a move's name: its inputs, "Leads to" with a button per state, then what is said of the state being played (a click on another of the buttons plays it and says that one's; a state chosen in "All states" says the same). First its line, "Startup 3 · Active 4 · Recovery 5 ticks (12 in all) — Damage 23 (3 on guard) · Hits MAF · Guard MA": the timing is computed from the attack boxes of the animation, the rest is read from the state's text (decisions 032 and 038). A damage that needs the match is given as written with what it depends on; one that does not, with its value. Then, each only when there is something to say:

- the variable that carries the command to the state, and the state that sets it;
- the attacks one by one when there are several (a list that scrolls), each with its triggers and "See the source" on its line;
- in the error colour, "This hit never comes: ..." with the line and the fact it meets, only when it is certain;
- where the state goes when it does no damage itself, or where its hit puts the player, each state a link with its damage;
- for an attack, "Can be cancelled into" and "Attacks that can be cancelled into it": closed lists with their count (open up to 6), by what the attack must have done, each state a link with its commands.

A command that leads to no state says what is known: no state asks for it, the state it is read in and where that goes on to, or the states that read it for something else.

Beside the stage: a "Show collision boxes" switch, Step (when stopped) and the frame counted.

"See the source" beside the state playing and after "Leads to" opens the lines of those states in a popup (decision 033).
