---
date: 2026-12-24
status: accepted
---
# Links between sections, history, sounds with a move, and the default palette

**Context:** Item 034. A state, an animation, a sound or a sprite was named in one section and could only be found by hand in another. The sections showed a title and a sentence of explanation on two lines, which took room from the picture. A move played in silence. And the viewer drew every sprite with the sheet's own palette, where Ikemen GO draws the character with the palette its `.def` gives first (Blanka (SFA) `4301,1` is a black silhouette in the sheet's own palette and green with `blanka01.ACT`).

**Links and history:** a name that something stands behind (`SectionNavigation.canOpen`) is an `<a class="section-link" href="#sounds/11,1">`; one with nothing behind it (a state no file defines, a common `F` sound) is plain text. The address is the place: `#<section>` or `#<section>/<target>` (`#commands/200`, `#animation/200`, `#sprites/0,5`, `#sounds/11,1`), opened directly it selects the section and the target once the character is loaded. A click on a link replaces the current history entry with `{section, focusKey}` and pushes the target's, so Back (the browser's button or Alt+Left, which is the browser's own Back: there is no code for it) returns to the section and focuses the link that was used (`data-focus-key`), or the section heading when the link is gone. `shell/section-router.ts` owns `popstate`, `shell/navigation.ts` the address grammar and `createLink`. The tabs are driven from code with the kit's `select` (kit 0.27, trigger `"api"` so the router does not count it as a user switch).

**Sounds with a move:** `sounds/sound-cues.ts` turns the `PlaySnd` of the states into cues. Only a plain cue is played: `Time = N` or `AnimElem = N` as the only line of a trigger group (for a `.cns`, the library's `triggerAll`/`triggerGroups`; for a `.zss`, the conditions around the controller) with a `value` of two plain numbers. Anything else (a condition, an expression for the value) is counted and said once ("1 sound depends on a condition or an expression, and is not played."). An engine common sound (`F`) is neither played nor counted. A `Time` cue is a timer from the start of the state; an `AnimElem` cue fires when that frame is shown, so the two can differ by the time a frame takes to decode. Off by default, a visible switch in Commands and Animation, the Sounds section's volume, a separate player so the sound browsed is not stopped. Not verified against the engine: the cue is the time the state's own counter would reach, the animation looping on its own.

**One-line headers:** `shell/section-header.ts` gives each section's `<wuik-section-header>` its title and a `<wuik-help-hint>` carrying the sentence (`slot="help"`); the GIF exports stay in `actions`, on the title's line (their status line takes room only when it has text). At 1440×900 the picture gains 24 px (Sprites 657 to 681, Commands 612 to 656, Sounds 697 to 742).

**Default palette:** corrected after v0.25.0, after a run of the real Ikemen GO (decision 031): a character is drawn with palette 1, not with `pal.defaults[0]`. See decision 031.

**Visual tests:** the baselines fail from 2 pixels in 10,000 (`maxDiffPixelRatio` 0.0002) and the toolbar's version has a fixed width in a screenshot (`tests/visual/screenshot.css`), as stage-editor does.
