# character-viewer-web

A static web page for browsing everything about an [OpenKakutou](https://github.com/openkakutou) (MUGEN/Ikemen GO-compatible) character: sprites, palettes, animations, and full characteristics — so a character's construction can be thoroughly checked. It also has an in-game preview mode, with buttons to trigger animations live and a one-click list of special moves.

<!-- vibe:begin:features -->
This project is in early-stage development. It opens on a full-frame screen to load a character: pick or drag in the whole character folder (containing its `.def`, `.air`, `.sff`, and `.cns` files). If the folder has more than one `.def` file, you're asked which one is the character; the app then finds the referenced sprite/animation/constants files by the exact name the `.def` gives them, and clearly names any referenced file it can't find instead of guessing. Loading switches to a workspace with a toolbar showing the character's name and a section list — Characteristics, Palette, Sprites, Animation, In-game preview — that shows one section at a time instead of a long scrolling page, and remembers exactly where you left each one when you switch back. A "Load character…" action in the toolbar lets you switch to a different character at any point in your session: it opens the same folder picker in a popup while the character you already have stays fully visible and usable behind it, so a cancelled or failed attempt never loses your place — only a successful load replaces it, resetting each section to its own default view while keeping you on whichever section you were looking at. Characteristics shows the character's name, animation count, sprite count, and full list of combat states automatically, along with its author and the sprite/animation/sound/command/combat-logic/state files it references, whenever the character's own file sets them. Every sprite in its sheet can be browsed group by group with its actual image shown on selection — decoded only when you pick it, so even a sheet with hundreds of sprites stays fast to browse. Its preview opens fit to the sprite and can be zoomed and panned: scroll the mouse wheel over it to zoom in on the cursor, drag to pan, or use the keyboard (arrow keys pan, +/- zoom, 0/Home resets the view). Animations can be played back: pick one, then play, pause, or step through it frame by frame, with each frame held for its own correct duration and playback able to loop back to the animation's own loop point; leaving the Animation section while it's playing pauses it automatically. An optional overlay shows each frame's attack and vulnerability collision boxes on top of the sprite. Any animation can be exported as a downloadable animated GIF with its current palette and correct per-frame timing, and a one-click "Export Stand" shortcut downloads the character's standing animation without needing to find and select it first — trying to export a Stand animation the character doesn't define shows a clear message instead of a broken download. You can also see which external palette (`.act`) files the character references and upload one to preview every sprite and animation frame recolored with it — an invalid or wrong-sized file shows a clear error instead of breaking anything, and a reset button returns to the character's own colors. In-game preview lists every one of the character's animations as its own button: clicking one plays it live, looping continuously to show how it actually behaves in a match; switching to another animation replaces it cleanly, and clicking the playing animation's own button again stops it, freezing on its last frame. A Commands section lists every command of the character's `.cmd` file as one move per name (a name defined several times is one move with several inputs), each with its input drawn as arrows and buttons the way Ikemen GO reads it (with a legend of the signs), its time and buffer, and the states it leads to; clicking one plays the animation of the state it leads to, and the list can be searched by name, by input ("QCF", "236") or by state. The commands every character carries (holds, recovery) and the computer's own are folded apart. Below them, every one of the character's combat states can still be force-played the same way — a state with no clearly associated animation is shown with a plain note instead of failing silently. A character with no `.cmd` file shows a plain note instead of an error. A Sounds section lists the sounds of the character's `.snd` by group and number with their format and length, plays them one at a time (Escape stops), says which states play each, and lists the ones that cannot be decoded with the reason. The app is available in English or French, switchable live from a language selector in the toolbar with no page reload — your choice is remembered on your next visit, and it starts in your browser's own language the first time. A Preferences popup, opened from a toolbar icon, offers a "Beginner mode" toggle (off by default): turning it on shows a small info icon next to MUGEN/Ikemen-specific terms across Characteristics, Palette, Sprites, and Animation, revealing a plain-language explanation on hover or keyboard focus — turning it off hides every icon again immediately. The choice stays for the rest of your session, including after switching sections or loading a different character.
<!-- vibe:end:features -->

<!-- vibe:begin:install -->
Requires [Node.js](https://nodejs.org/) `^20.19.0` or `>=22.12.0`.

```sh
npm install
```

Verify the install worked by running the test suite:

```sh
npm test
```

To update dependencies to their latest allowed versions:

```sh
npm update
```

Download a specific version of the `character` library's WebAssembly build (needed to load a character):

```sh
npm run wasm:download -- v0.43.0
```
<!-- vibe:end:install -->

<!-- vibe:begin:usage -->
Start a local dev server with hot reload:

```sh
npm run dev
```

Build the static site for production (output in `dist/`):

```sh
npm run build
```

Preview a production build locally:

```sh
npm run preview
```

Run the test suite:

```sh
npm test
```

Run the linter/formatter (auto-fixes issues in place):

```sh
npm run lint
```

Run the visual-regression suite (compares real rendered screenshots against committed baselines):

```sh
npm run test:visual
```
<!-- vibe:end:usage -->

<!-- vibe:begin:docs-index -->
- [docs/architecture.md](docs/architecture.md) — how the app is put together: the main modules, how a character's files flow through them, and its WebAssembly dependency.
- [docs/development.md](docs/development.md) — local dev setup notes, including how to fetch the `character` library's WebAssembly build and how the test suite runs without real network access.
- [docs/testing.md](docs/testing.md) — how the test suite is structured, including how it exercises the real WebAssembly module and works around test-environment quirks.
<!-- vibe:end:docs-index -->
