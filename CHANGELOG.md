# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [Unreleased]

## [0.34.0] - 2026-12-25

### Added

- Commands tells the damage of a move, or why there is none, from the character's own text. A damage written as an expression is shown, with its value when it needs nothing of the match, else with the variables it depends on. The attacks of a state are listed apart when there are several (HitDef, Projectile, TargetLifeAdd), each with its triggers and "See the source" on its own line. A state that does no damage itself says where it goes (the states it changes to, the helpers it makes, the state its hit or its counter puts the player in), each a link with the damage found there, one step.
- "This hit never comes: ..." under an attack whose triggers cannot be met: an element the animation does not have, a time after the state is gone, no attack box (Clsn1) left, a line that is never true. Said only when the text proves it (decision 038 lists the conditions): 15 of the 4,293 attacks of 51 characters.
- A command whose state is picked through a variable (an input buffer) is followed: Morrigan's `QCFx2` and every button of Blair lead to their states, "By way of helper(10371), var(40), which state 10371 sets". A command that leads nowhere says whether no state asks for it, in which state it is read and where that goes on, or which states read it for something else.
- For an attack, "Can be cancelled into" and "Attacks that can be cancelled into it", by what the attack must have done (touched, hit, nothing), each state a link with its commands.
- A state chosen in "All states" has the same detail as a move.
- Checks reads the `hitsound` and `guardsound` of a HitDef in a `.zss` too.

### Changed

- The module that reads a character runs in a worker, and the page answers meanwhile (decision 037). Longest task of the page from the folder dropped to the first section, CPU slowed 4 times, against v0.33.0: Kung Fu Man 2.2 to 0.6 s, Link 2.6 to 0.8 s, Dizzy 4.0 to 1.0 s (medians of 6 runs on a shared machine). The character does not come sooner.
- `character` v0.43.0. The controllers of the states are read alone (`loadStates`, light), without loading the character a second time, and the sprite sheet stays in the module by a handle that is freed when another character is opened. Main thread CPU of the first opening of Commands, against v0.33.0: Kung Fu Man 342 to 168 ms, Link 447 to 173, Dizzy 687 to 284; of Checks: 296 to 76, 445 to 137, 627 to 123.
- Commands shows the line of the state being played; the buttons after "Leads to" switch it.

### Fixed

- The damage on guard of a HitDef whose damage has commas inside parentheses (`ceil(ifelse(var(12)<7,7,var(12)))`) was read from inside the expression ("7 on guard").
- A HitDef that writes no damage was said to have one "by an expression"; it says "Damage 0 (none written)".

## [0.33.0] - 2026-12-25

### Added

- Checks tells the sounds a state plays that the `.snd` lacks (one line per sound group, with the samples) or that cannot be decoded (one line per reason), with the states as links and "See the source" opening each state on the line that names the sound. A `PlaySnd`, a HitDef's `hitsound` and `guardsound` with the `S` prefix are read; left out so that a good character is not accused: the engine's own sounds (`F`, and a HitDef sound with no prefix), a negative group, an expression, and everything when there is no `.snd` to look in. On Etna sound 0,0 (no data chunk) is told with state 700. Run on 21 characters of the collection: 9 with no line, 8 with 1 to 3, 4 with 6 to 27 (decision 036).
- In Commands, "See the source" of a move or of the state that plays opens on the `damage` line of the state's first HitDef (the `type = HitDef` line when it sets none), marked, instead of the top of a state of hundreds of lines.

### Changed

- The character is loaded without the controllers of its states (`character` v0.42.0, `controllers: false`): Dizzy's answer goes from 3.38 to 0.79 MB and the call from 494 to 302 ms of CPU. A section that reads them (Animation, In-game preview, Commands, Checks) has them read when it is first opened, and says "Reading the states…" meanwhile; Sounds says which states play a sound once they are read. Main thread CPU, folder to first section: Kung Fu Man 718 to 652 ms, Link 882 to 722, Dizzy 1335 to 1019. Opening Commands or Checks for the first time now costs 0.25 to 0.6 s of CPU more (the library reads the whole character again to give the controllers): a person who opens neither is better off, one who opens either is worse off; item 042 asks the library for a read of the controllers alone. No worker (decision 036).
- The calls to decode sprites made in the same tick for the same sheet and palette are sent to the module as one.

## [0.32.0] - 2026-12-24

### Added

- "See the source" on an animation (Animation, beside the sprite of the frame): the lines of its action in the `.air`, opened on the line of the frame shown and marked. The lines come from `actionSpans` (`character` v0.41.0).
- In Checks, a "See the source" after the line of a state that plays an animation the `.air` lacks (the `anim =` line is marked) and of a state named by a `ChangeState` no file defines (the `value =` line of that `ChangeState` is marked, in each state that names it). The popup marks the line it was opened for (kit 0.29.4, `marked-line`); Dizzy's missing state 3109 opens on line 38865 of `dizzy.cns`.
- `character` pinned to v0.42.0 (nothing used of its lighter `load` yet: see decision 035).

## [0.31.0] - 2026-12-24

### Changed

- The first section shows much sooner after a folder is dropped. A section other than Characteristics and Sounds is built when it is first opened (or named by a link or the address), not all eight at once; the rows of "All states" in Commands are made when the group is first opened or searched. What a link can open is told from the character's data, so a link is drawn without its section being built. Measured in Chromium with the CPU slowed 4 times, median of 3 interleaved runs, from the folder dropped to the first section: Kung Fu Man 8.7 s to 4.9 s, Link 23.8 s to 4.7 s, Dizzy 11.2 s to 5.6 s; the DOM after the first section: Dizzy 69,156 nodes to 6,527.
- The WASM module that reads a character is loaded while the folder is being chosen, and its glue and binary are fetched together. The decoder of the Sounds section (snd, 2.8 MB) is loaded when Sounds is first opened, not for every character loaded.
- Characteristics: each state number is a link to the state in Commands (they were inert tags: 316 on Dizzy).
- Kit 0.29.3: one shared stylesheet per component and a lighter list row.

## [0.30.0] - 2026-12-24

### Changed

- snd pinned to v0.8.0, which reads a `.snd` as Ikemen GO does (4 sounds of 54,309 refused in the collection, 209 before): the viewer no longer repairs a sound before handing it to snd (`playableWave` removed).

### Changed

- The "See the source" popup opens on the first line of the state, and its numbers are the file's own (kit 0.29.2: `first-line`, and a read-only field opens at its start). It used to open on the last lines, numbered from 1.
- Checks, grouped by cause: one line per sprite group that lacks images ("Group 500: 24 sprites are not in the sprite sheet (images 0 to 23). 2 animations name them: 500, 501."), one line per animation the .air lacks with all the states that play it. Link went from 260 lines to 30.
- Commands: a state whose `anim` names an animation the .air does not define says "State 4551 plays animation 871, which the .air does not define" instead of "No animation associated with this state".
- Animation: a frame that names a sprite the sheet lacks says "This frame names sprite 500, 7, which the sprite sheet does not have" instead of the library's raw message.

## [0.29.0] - 2026-12-24

### Added

- "See the source" on a state, in Commands (the state playing, and the states a move leads to) and in Animation (the states that play it): a popup with its lines as written, read only and coloured (`.cns` and `.cmd` as `;`-comments, headers and keys, `.zss` as character-editor colours it), with the file and the lines it stands on ("kfm.cns, lines 251 to 303"). The lines are cut by the library's `stateSpans` (`character` v0.39.0).
- A Checks section: what a character lacks, one line to a problem, the thing named a link to its section: the animations the engine's common states play, the portraits (9000,0 and 9000,1) the select screen reads, a state that plays an animation the `.air` lacks, an animation whose frames name sprites the sheet lacks, a `ChangeState` to a state no file defines. Sprites used by no animation are a note, folded: most characters have dozens. Kung Fu Man has no problem.
- Onion skin in Animation, off by default: the frame before (red) and the frame after (blue) behind the one shown, on the animation's own box. Sprites only.

### Fixed

- 211 sounds of 54,309 in the collection were listed as refused ("truncated chunk") though the audio is whole: a `LIST` or `ID3` tag cut at the end of the file (203 of them), an odd last byte of 16-bit data (3), a data chunk the file cuts short (1). The game's decoder stops at the audio; so does the viewer's reading now, and snd is given the sound without the cut tail. 4 sounds stay refused (not RIFF 3, no data chunk 1), and one `.snd` whose table cannot be read. No sound of the collection has a format other than PCM.

## [0.28.0] - 2026-12-24

### Added

- In-game preview and Commands: a switch for the hit boxes (over the sprite or the 3D model, hung from the stage's fixed axis), a Step button for when playback is stopped, and the frame counted. Commands says under a move's name its startup, active and recovery in ticks, computed from the attack boxes of the animation its state plays (the parts of the attack with the gaps between them in brackets: "Active 3 (12) 3 (12) 3"), and the damage and the hit and guard flags the state's `HitDef` writes (an expression is said to be one, a flag the `HitDef` does not write is said to be the game's default, "MAF (default)" to hit and no guard; the letters are explained in the section's help); In-game preview says the same under the animation, for the first state that plays it.

- A move whose state the viewer cannot read says where it is chosen ("Its state is chosen in Akiha-command.zss, which the viewer does not follow") instead of "Leads to no state".

### Fixed

- A file the `.def` names with folders (`Young_Link_unotag\Young_Link.cns`) is found by those folders when two files share its name, as the engine reads the path from the `.def`: Link (Young) did not load ("2 files share that name") and Nappa's commands were missing.
- Kit warnings in the console are gone: the progress bars and the Sounds section's Play button are named when they are made (the Play button was connected empty).

### Changed

- Moved to web-ui-kit 0.29: the language switcher names itself and a section's tab is renamed by its panel's `label` alone (the app's copies are gone).

- A sprite character has a margin of 8 pixels on every side of its stage in Animation, In-game preview and Commands (the hair of Kung Fu Man touched the top edge); the exported GIF keeps the sprites' own size.
- Animation: the frame counter moved to the line below the controls, so that at 1024 pixels the toggles take one line (two for a 3D character, with "Facing left").

## [0.27.0] - 2026-12-24

### Changed

- A 3D character fills its stage, in Animation, In-game preview and Commands: the stage is framed on what the whole action covers (the model in every pose of the action, the axis, and the collision boxes when shown), so the model does not move from one frame to the next, with the axis cross and floor line as for sprites. It is drawn at twice the size of the screen at least, so it stays sharp when zoomed. At 1440 by 900 the mannequin's action 0 takes about 0.9 of the stage's height where it took a third.
- The Palette section of a 3D character with no sprite sheet shows only the model's palette variants: no `.act` to load, no "references no external palette files".
- Animations keep the `.air`'s cadence against the clock: a frame drawn late takes its lost time off the next one, so an action lasts the ticks its `.air` says. 3D models are drawn without multisampling (the same picture at 2x or more, ten times faster where WebGL is in software), which keeps a frame of 3 to 6 ticks within its time. Measured on the mannequin in a browser: whole passes of 11 actions last 1.00 to 1.03 times their ticks.
- Moved to web-ui-kit 0.28: rows and buttons are focused with `focus()` on the host, truncated sound rows use `truncate` instead of a native `title`, and the places where nothing is found (no animation, no sprite, no match) are empty-state notices. A link names what it opens ("State 200", "Sound 5, 0"), not just its number.
- Tests: the accessibility tree of each section is kept as a test (`tests/visual/aria-tree.visual.spec.ts`).

### Fixed

- A test of the Commands section depended on a 150 ms window: the fixture's action 200 names sprites its sheet lacks, so the stage shows the error of the missing sprite for good after two frames. It now checks what stays.

## [0.26.0] - 2026-12-24

### Added

- 3D characters (OpenKakutou format: a `.def` with `model = x.glb`): the Animation, In-game preview and Commands sections play the model, frame by frame, with three.js (loaded only for such a character). In Animation the collision boxes hang over the model, and a "Facing left" switch turns it around (never mirrored). The Palette section offers the model's palette variants and the Sprites section says what the sheet is (none, or the effects beside the model). The `character` sample (the mannequin, 68 actions) plays in full.
- The Palette section names the palette in use ("Palette in use: act001.act"), lists every `.act` of the `.def`, one click each, and the choice stays across sections.

### Fixed

- A character is drawn with its palette 1, what Ikemen GO draws first (checked in the real program on Hiryu, Sakura (CVS) and Yoko Littner, whose `pal.defaults` starts with 4), not with the first of `pal.defaults` that v0.25.0 used: Hiryu is purple with a red scarf, as in the game.

## [0.25.0] - 2026-12-24

### Added

- Links between sections: a state named in Animation, Sounds or Commands, a sound named in Commands, and the sprite shown in Animation open the section on it, chosen and in sight. Back (the browser's, or Alt+Left) returns to where you were, with the link focused; the address says where you are (`#sounds/11,1`, `#commands/200`). A name with nothing behind it (a state not in the files, a common sound) stays plain text.
- A switch "play the sounds" on Commands and Animation, off by default: a move or an animation plays the sounds its `PlaySnd` puts at a plain time or frame of the state (`Time = 3`, `AnimElem = 2`), at the Sounds section's volume. Sounds that depend on a condition or an expression are not played, and a line says how many.

### Fixed

- A character is drawn with the palette its `.def` gives first, as Ikemen GO does, not with the sheet's own: Blanka (SFA) sprite 4301,1 was a black silhouette and is now green. The Palette section shows it as the active palette and Reset returns to it; the Animation, In-game preview and Commands sections use it too.

### Changed

- Each section's title and its explanation are on one line, the explanation in a help hint: the picture is larger (at 1440 by 900, Sprites 885 by 657 before, 885 by 681 after).
- Moved to web-ui-kit 0.27 and to `character` v0.36.1, which reads sprite sheets of version 1 as Ikemen GO does: a sprite that links to another shows that one, where it showed another picture or an error (Mai (2002) 190,0 was a standing pose and is now the 77 by 91 pose of Ikemen GO; 74,029 sprites of 394 characters of the collection were wrong).
- A reason with nothing to list in Sounds and Commands is an empty-state notice, and the reading of a large `.snd` and the loading of a folder show a progress bar.
- The visual tests fail from 2 pixels in 10,000 (was the kit's default), and the toolbar's version has a fixed width in a screenshot.

## [0.24.0] - 2026-12-24

### Added

- A Sounds section: the sounds of the character's `.snd` by group and number, each with its format and length, played at the click and stopped (button, or Escape), one at a time, at a volume that is kept from one visit to the next. Those that snd cannot decode are listed with the reason (Blanka's and Zelda's each have one, a truncated chunk); a character with no `.snd` says so, and so does one whose file is missing or is not a `.snd`. Search by group and sample ("5 1"), by a state ("state 200"), "unused" or "undecodable". The largest `.snd` of the collection (122 MB, 524 sounds) opens without a task of the page over 100 ms, and a sound is decoded, by snd's own WASM build, only when it is played.
- Who plays each sound: the states whose `PlaySnd` names it (a plain `group, sample` value, in a `.cns` or a `.zss`; the engine's common `F` sounds are told apart), as animations name their states. A sound no state plays is said so. The Commands section shows the sounds of a state, and of the states a move leads to.

### Changed

- Moved to web-ui-kit 0.26, whose package ships its type declarations: the hand-written `src/types/web-ui-kit.d.ts` is gone.
- `scripts/download-wasm.mjs` is character-editor's, which takes `--repo` and `--out`: the workflow downloads snd's WASM build (v0.7.2, the editor's pin) into `public/wasm/snd/`.

## [0.23.0] - 2026-12-24

### Added

- The states of every state file the `.def` names are read, as Ikemen GO reads them: `st`, `st0` to `stN` and `stcommon`, `.cns` and `.zss` alike (the `<name>.zss` sibling of a missing file too), each found by its name in the picked folder. The moves of Takuma XIII, Riesz, Yoshi, Juri and others now play the animation of the state they lead to (Takuma 3 of 58 moves before, 40 now; on ten characters of the collection 143 of 622 moves before, 249 now). A `.zss` state is read from its header and from the `ChangeState` and `ChangeAnim` of its script, each with the conditions around it; the script is not evaluated.
- A "State files" section in Characteristics says what became of each state file: read, not in the folder (the engine's own `common1.cns`, which Ikemen GO takes from its `data/` folder, is a fact and not an error), could not be parsed or read, or named by two files. One file never hides the others.
- The animations of an Ikemen GO character name their states: Akiha went from 0 of 1593 animations naming a state to 127 listing at least one ("state" in the search).
- The launch screen has the theme switch and the language selector in its corner.

### Changed

- At 390 px the toolbar takes two rows instead of three: "Load character…" is "Load" on a narrow viewport (its full name stays for assistive technology), and the Preferences icon is now three sliders, no longer a sun beside the theme switch.
- Moved to web-ui-kit 0.25. The copies of the app are gone: `list-navigation.ts` and `theme-toggle.ts` (the kit's `attachListNavigation`, `createThemeController` and `<wuik-theme-switch>`; the choice already made is kept, same storage key). The search fields are the kit's search input, with its clear button; a row's second line (the states of an animation, what a move leads to) is the kit's `secondary` slot; a group header is a row with `heading-level`; the Preferences button is the kit's icon button. The hand-written `src/types/web-ui-kit.d.ts` stays: the 0.25.0 package on npm ships no declarations (the repository's 0.26.0 does).

## [0.22.0] - 2026-12-24

### Added

- The Special moves section is now Commands: every command of the character's `.cmd` as a move (commands of one name, such as Kung Fu Man's two TripleKFPalm, are one move with its inputs), its input drawn as arrows facing right and buttons as Ikemen GO reads it (`~ / $ * > + | ,`, charge times, with a legend), its time and buffer (the command's own, the file's, else Ikemen GO's 15 and 1), the states it leads to when the file says so, and a click plays the animation of the first one. Search by name, by input ("QCF", "236") or by state. The commands every character carries (holds, recovery) and the computer's own are folded apart; the list of every state, as before, is its last group. A character without a `.cmd` shows a note, not an error.

### Fixed

- The names of a Shift-JIS `.cmd` are read as the text they are (they came back as replacement characters).

## [0.21.0] - 2026-12-24

### Added

- The Animation section has a searchable list beside the stage instead of a plain select. Type a number (every number that starts with it), a usual name ("walk", "dizzy": the names MUGEN reserves its numbers for, in English and French) or a state ("state 200"); every word typed must match. The animations with a usual name are grouped by theme (stance and walking, jumping, guarding, being hit, falling...), the others by the hundred ("200 to 299"), each group with a count and opened or closed from its header. A row says which states play the animation when the data says so (a state header's literal `anim`, a `ChangeAnim` with a literal value; an expression is not evaluated). The list is one tab stop for the arrow keys, Home, End and typing; Down from the search field goes to the first match, Enter chooses it.
- A theme switch in the toolbar. The page follows the system's light or dark preference until you switch, and remembers your choice.

### Changed

- The animation picker is no longer a `wuik-select`: its `animationPlayer.animationSelectLabel` text is gone.

## [0.20.0] - 2026-12-23

### Fixed

- While an animation plays, the frame shown stays on screen until the next one is drawn, instead of blinking at every frame (Animation, In-game preview, Special moves). A late decode never overwrites a newer frame, and a frame whose sprite is missing still shows nothing.
- An animation is now drawn at one scale, standing on its axis: the Animation, In-game preview and Special moves stages no longer fit each frame to the box on its own, so a character with a larger frame is no longer drawn smaller and no longer jumps about. The box is the union of all the animation's frames placed by their sprite axis and their offset (a flipped frame is mirrored about its axis, its offset is kept), plus the collision boxes while they are shown. The view is fitted once, when the animation changes (or the collision boxes are shown or hidden); a zoom or a pan you made stays through the frames and is only reset when you pick another animation.
- The exported GIF follows the same rule: its frames keep their offsets and flips and share one scale.

### Changed

- Moved to web-ui-kit 0.24. The folder drop zone has its own "Choose a folder" action and shows an error look, not the green one, when the folder could not be loaded; "Choose a different folder" clears it. "Load palette override" is the kit's file button. State numbers are the kit's tags. The beginner-mode info icon is the kit's help hint, whose popover now stays inside the screen. The app's own workarounds for these are gone.

### Added

- A small cross and a faint ground line mark the axis on the three stages, so movement can be judged. They are not in the exported GIF.

## [0.19.0] - 2026-12-23

### Changed

- Moved to the redesigned shared look (web-ui-kit 0.17, "Studio": dark by default, new colour tokens, 14 px text and 34 px controls).
- The first screen now names the app and says what it does, and takes the character folder through a drop zone you can click or drop a folder on, instead of the browser's bare "Choose Files" button. When a folder holds several .def files, you pick one from a radio list and confirm with a button.
- Every section now opens with a heading card carrying one sentence of help, with the same wording as the section list ("Animation", "In-game preview", "Special moves"). The Characteristics heading is the character's name and author.
- The sprite list, the animation, in-game preview and special moves screens now use the whole window: a scrolling list beside a large preview, instead of a short box and an empty page. The animation, in-game preview and special moves stages are zoom-and-pan viewports like the sprite browser, so a big character fits and a small one is not lost.
- Sprite groups and sprites, and the in-game preview and special move lists, are rows from the shared kit (an arrow on groups, an accent bar on the selected or playing row).
- Play, Step, Export GIF, Export Stand, "Load palette override", "Reset" and "Load selected file" are shared-kit buttons. The animation list is the kit's dropdown with a visible label. Loop, Show collision boxes and Beginner mode are switches. The palette file picker is a button instead of the browser's file control.
- The sprite preview no longer ends up tiny in a corner after a palette is applied from the Palette page: it is fitted again as soon as its section is shown.
- The first screen has a "Choose a folder…" button inside the drop zone, and lists what the viewer shows once a character is loaded.
- The Palette page shows the character, recoloured live, beside the 256 colours of the active palette. The palette files the character names are buttons: one click applies a file found in the folder you already gave; a file that is not there, or that matches several files, is disabled and says why. "Load palette override" stays for a file from outside the folder.
- In the section list, the arrow keys move between sections and stay on the list; Enter, Space or a click goes to the section's heading.
- On a narrow screen (a phone) the toolbar wraps, the section list becomes a strip above the content, and nothing scrolls sideways any more. A long character name is cut with an ellipsis in the toolbar and shows in full on hover. The Preferences icon now shows its name on hover.

## [0.18.0] - 2026-09-23

### Added

- A "Preferences" icon in the toolbar opens a popup with a "Beginner mode" toggle, off by default. Turning it on shows a small info icon next to MUGEN/Ikemen vocabulary (Statedef, palette overrides, sprite groups, collision boxes) across the Characteristics, Palette, Sprites, and Animation sections — hovering or keyboard-focusing an icon reveals a short plain-language explanation. Turning it off hides every icon again immediately, with no other visual change. The setting stays as you left it for the rest of your session, including after switching sections or loading a different character.

## [0.17.0] - 2026-09-23

### Added

- A "Load character…" toolbar action lets you switch to a different character at any time during a session, from any section, without reloading the page. It opens a popup with the same folder-picker widget as the very first load; the character you already have loaded stays fully visible and usable behind it until the new one actually loads successfully. A failed or cancelled attempt leaves everything exactly as it was. A successful switch resets every section back to its own default view but keeps whichever section you were looking at selected.

## [0.16.0] - 2026-09-22

### Added

- Automated screenshot comparison tests now cover the sprite browser's decoded sprite preview, the animation player's Clsn hit/hurt box overlay on and off, and the palette picker's live-recolored preview after applying an external palette, guarding against a rendering regression going unnoticed. They run as their own job in the deployment pipeline, separate from the regular test suite, and block publishing on a diff.

## [0.15.0] - 2026-09-22

### Added

- The app is now available in French in addition to English, switchable live from a language selector in the toolbar (no page reload needed) — your choice is remembered the next time you visit. The language you get on first visit matches your browser's own language setting.

## [0.14.0] - 2026-09-22

### Added

- The Sprites panel's preview can now be zoomed and panned: scroll the mouse wheel over it to zoom (centered on the cursor), drag to pan, and it still opens fit to the selected sprite the same way as before. Fully usable from the keyboard too (arrow keys pan, +/- zoom, 0/Home resets the view).

## [0.13.0] - 2026-09-20

### Added

- Loading a character is now done by picking or dropping a whole character folder, instead of selecting the 4 files one by one. If the folder has exactly one `.def` file, it's used automatically; if it has more than one, you're asked which one is the character. The app then finds the referenced sprite/animation/constants files by the exact name the `.def` gives for them — a folder with extra or leftover files of the same type no longer causes the wrong one to load. A referenced file that can't be found anywhere in the folder shows a clear error naming it, with a "Choose a different folder" option to retry.

## [0.12.0] - 2026-09-20

### Added

- The Animation Player now has "Export GIF" and "Export Stand" buttons. "Export GIF" downloads the currently selected animation as an animated GIF, using the current palette and correct per-frame timing. "Export Stand" downloads the character's standing animation in one click, without needing to find and select it first. A frame with no sprite exports as a blank, transparent frame instead of breaking the export, and trying to export a Stand animation the character doesn't have shows a clear message instead of downloading a broken file.

## [0.11.0] - 2026-09-17

### Added

- The Characteristics panel now shows the character's author (when the loaded `.def` file sets one) and a "Files" section listing the sprite, animation, sound, command, combat-logic (constants), and extra state files it references, each shown as its plain file name. Fields the source file leaves empty are simply left out, never shown as blank or "undefined".

## [0.10.0] - 2026-09-07

### Added

- The workspace now has a "Special Moves" section listing every one of the loaded character's states as its own button. Clicking one force-plays that state's associated animation live in its own preview, looping continuously — the same trigger/replace/click-again-to-stop behavior as the existing "In-game preview" animations list, but keyed by combat state instead of by raw animation number. A state with no clearly associated animation (its animation reference is missing, points at nothing loaded, or is a formula this app doesn't evaluate) is shown with a plain "no animation" note in the list and, once clicked, a clear status message — never a silent failure or a broken image.

## [0.9.0] - 2026-09-06

### Added

- The workspace now has an "In-game preview" section listing every one of the loaded character's animations as its own button. Clicking one plays it live, looping continuously to show how it actually behaves in a match. Clicking a different animation while one is playing switches to it immediately with no overlap or stuck frame, and clicking the currently playing animation's own button again stops it, freezing on its last frame.

## [0.8.0] - 2026-09-06

### Added

- The app now opens on a dedicated full-frame launch screen to load the first character, then switches to a persistent workspace: a toolbar showing the character's name plus a vertical section list (Characteristics, Palette, Sprites, Animation) that shows one section at a time instead of stacking every screen on one long, scrolling page. Switching sections keeps each one's own state exactly as it was left — an expanded sprite group, the selected sprite or animation, the current playback frame, loop and collision-box toggles. Leaving the Animation section while it is playing pauses it, so it never keeps advancing frames off-screen; coming back shows it paused at the same frame rather than resuming on its own.

## [0.7.0] - 2026-08-31

### Added

- Users can now see which external palette (`.act`) files a loaded character references, and upload one to preview the sprite browser and animation player recolored with it. An invalid or wrong-sized file shows a clear error instead of crashing or silently being ignored, and a "reset" action returns to the character's own colors at any time.

## [0.6.0] - 2026-08-18

### Added

- Once a character is loaded, its animations can now be played back frame by frame: pick an animation, then play, pause, or step through it one frame at a time, with each frame held for its own correct duration. Playback can loop back to the animation's own loop point instead of stopping at the end. An optional overlay shows each frame's attack and vulnerability collision boxes on top of the sprite. A frame with no sprite (a legitimate authoring convention for gaps in an animation) shows as an empty frame instead of an error.

## [0.5.0] - 2026-08-11

### Added

- Once a character is loaded, its sprites can now be browsed: pick a sprite group, then a specific sprite, to see its actual decoded image (not just its dimensions). Sprites are only decoded when selected, so browsing a character with hundreds of sprites stays fast. A sprite that fails to decode shows a clear message instead of a broken image.

## [0.4.1] - 2026-08-10

### Fixed

- The version number shown in the app's toolbar now always matches the actual deployed release instead of being stuck at an old value — it previously stayed hardcoded at an early development version regardless of what was actually released.

## [0.4.0] - 2026-08-10

### Added

- Once a character is loaded, its name, total animation count, total sprite count, and full list of combat state (Statedef) numbers now display automatically as the app's first real screen — no extra click needed. A character with no animations, sprites, or states shows that explicitly instead of a blank section, and loading a different character afterward fully replaces what's shown.

### Fixed

- Some real character files that previously failed to load entirely — because they use MUGEN/Ikemen's "no sprite shown" animation convention with a value other than exactly `-1` (a pattern some community characters use) — now load correctly, via an updated `character` library.

## [0.3.0] - 2026-08-09

### Added

- Users can now load a character by selecting its 4 files (`.def`, `.air`, `.sff`, `.cns`) through a file picker or by dragging and dropping them, in any number of gestures. Missing, conflicting (two files of the same type), unreadable, or corrupt files are called out clearly, and the app automatically loads and confirms the character once all 4 are valid.

## [0.2.0] - 2026-08-09

### Added

- Added a script (`npm run wasm:download -- <version>`) to fetch a specific `character` release's WebAssembly build directly, so setting up this project no longer requires a Go toolchain or a local checkout of the `character` repository.
- Added the internal bridge that loads a character's data (name, animations, sprites, combat states) from `.def`/`.air`/`.sff`/`.cns` files via the `character` WebAssembly module, laying the groundwork for the viewer's upcoming screens.
- Adopted the org's shared `web-ui-kit` design system: the app now uses its standard layout frame (toolbar + main content area) and design tokens, so upcoming screens will look and behave consistently with the rest of the OpenKakutou tools.

[Unreleased]: https://github.com/openkakutou/character-viewer-web/compare/v0.34.0...HEAD
[0.34.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.33.0...v0.34.0
[0.33.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.32.0...v0.33.0
[0.32.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.31.0...v0.32.0
[0.31.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.30.0...v0.31.0
[0.30.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.29.0...v0.30.0
[0.29.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.28.0...v0.29.0
[0.28.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.27.0...v0.28.0
[0.27.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.26.0...v0.27.0
[0.26.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.25.0...v0.26.0
[0.25.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.24.0...v0.25.0
[0.24.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.23.0...v0.24.0
[0.23.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.22.0...v0.23.0
[0.22.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.21.0...v0.22.0
[0.21.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.20.0...v0.21.0
[0.20.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/openkakutou/character-viewer-web/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/openkakutou/character-viewer-web/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/openkakutou/character-viewer-web/releases/tag/v0.2.0
