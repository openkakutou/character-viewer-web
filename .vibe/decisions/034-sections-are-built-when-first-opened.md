---
date: 2026-12-24
status: accepted
---
# Sections are built when first opened

**Problem.** From the folder dropped to the first section took 8 to 24 s on a CPU slowed 4 times (a modest machine). A profile (Chromium CDP profiler and `Performance.getMetrics`, Dizzy: 69,156 DOM nodes after load) showed the eight sections built at once (animation list, command list, in-game preview with a row per animation, sprite browser, Checks), each a tree of kit components, for one section on view; the character library (WASM) and the kit's per-instance `<style>` made the rest.

**Decision.** `workspace-shell.ts` builds Characteristics and the list of Sounds (a link to a sound asks whether it exists) at once, and every other section the first time it is opened (`wuik-tab-change`), named by a link (`showTarget`), or by the address. A character switch empties the sections and builds the one on view. What a link can open (`hasTarget`) is told from the data (`animations`, `stateDefs`, `sprites`), so a link is drawn in a section without the one it names being built. A palette chosen is kept (`paletteChosen`) and given to a section built later. Commands makes the rows of "All states" when the group is first open, searched, or named by a link. The snd decoder is loaded when Sounds is first opened (`prepare()`), not when the list is made. `character.wasm` is warmed up after the launch screen is drawn (`warmUpWasm`) and its glue and binary are fetched together.

The palette page is built at once too, in the same tick: it applies the palette the `.def` names to the sections that draw sprites. Building it a tick later failed in the real-browser suite (the file picked could no longer be read), and the unit tests did not see it.

**Measured** (median of 3 runs, one session, the two builds interleaved, machine load 27 to 31, CPU slowed 4 times): folder to first section: Kung Fu Man 8.7 s to 4.9 s, Link 23.8 s to 4.7 s, Dizzy 11.2 s to 5.6 s. What is left is the library: `loadCharacter` returns 5.7 MB of JSON for Dizzy (0.5 s unthrottled, 2 s slowed) and the bytes are copied into Go (reported for the library).

**Not done.** The In-game preview builds a row per animation when opened (1 to 3 s on Dizzy slowed); `content-visibility: auto` on the rows was tried and did not show a gain beyond the noise, so it is not kept.
