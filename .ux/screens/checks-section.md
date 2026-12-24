---
slug: checks-section
title: Checks section
status: implemented
source: [src/checks/checks.ts, src/checks/checks-section.ts]
---

# Checks section

## Purpose

Tell a creator what a character lacks, from the data alone. See `.vibe/decisions/033-checks-source-of-a-state-and-sounds-the-game-plays.md`.

## Layout

A section header ("Checks", a "?" help), a summary line ("15 problems found." or "Nothing missing: 117 animations, 281 sprites and 59 states looked at."), one bullet per problem with the thing it names as a link to its section, and a folded note ("153 sprites are used by no animation") listing them as links to Sprites.
