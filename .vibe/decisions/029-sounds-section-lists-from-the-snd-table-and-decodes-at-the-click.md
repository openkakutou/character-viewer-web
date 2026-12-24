---
date: 2026-12-24
status: accepted
---
# The Sounds section lists from the .snd table and decodes at the click

**Context:** Item 024. character-editor's sound browser (its item 017) lists the sounds the `character` library gives in `sounds`, which the library decodes in full, as JSON, when it loads a `.snd`. The largest `.snd` of the collection is 122 MB (Piccolo Z2, 524 sounds): loading it that way would freeze the page and hold the whole audio as JSON.

**Decision, listing:** `sounds/snd-file.ts` reads the file's own table (github.com/openkakutou/snd `v1.go`/`v2.go`: a 24-byte header, then a linked list of 16-byte subheaders, the same for both versions; `header[12]` is 2 only for a v2 file) and, for each sound, the chunk headers of its WAVE data: group, sample, format and length. Nothing is decoded and no audio is copied. The file is read in pieces of 4 MB (`read-file-chunked.ts`), not in one go, so that no task of the page lasts over 100 ms because of it; the character's own WASM load, which was there before, is a task of its own of 0.5 to 1 s. The rows of a group are made when it opens (3000 sounds: 100 rows at first).

**Decision, decoding:** a sound is decoded when it is played, by snd's own WASM build (`openkakutou/snd`, pinned v0.7.2 in `deploy-pages.yml`, the same pin as character-editor, in `public/wasm/snd/`), through `sounds/sound-decoder.ts` (read only: `decode`, none of the editing calls). snd is given a file of that one sound (`oneSoundFile`), so a click copies a sound and not 122 MB. The module is loaded once the sounds are listed, so the first click does not wait for it. A decoded sound is kept for the next play.

**Undecodable:** a sound snd's decoder would refuse is listed with the reason, found from the same header (`inspectSound` copies the decoder's checks: not RIFF/WAVE, a chunk truncated, no `fmt `/`data` chunk, not PCM, bit depth not 8 or 16, an odd 16-bit data size, and, in a v2 file, a payload that is the path of an external file, which cannot be followed here). The decoder has the last word: a sound it refuses at the click gets its reason, a sound listed as undecodable that it decodes plays. On the twelve characters tried (1 662 sounds), 2 sounds were refused (Blanka SF4 `5300,1` and Zelda `2,11`, both a truncated chunk).

**Who plays a sound:** `sounds/sound-references.ts` reads the `PlaySnd` of every state, the way animations name their states: a `value` of two plain numbers (`5, 0`; a `.zss` writes `playSnd{value: s7000,46}`), the prefix `S` or none for the character's own `.snd`, `F` (or any other) for the engine's common sounds, which this `.snd` does not hold (Ikemen GO: compiler.go `paramPrefixValue`/`getDataPrefix`, ref 54d4148a). An expression names no sound. `wasm/merge-states.ts` now keeps a `.zss` `PlaySnd` with its conditions. A sound no state plays is said so; the Commands section names, for a state or a move, the sounds of its states.

**Playback and volume:** one sound at a time (starting one stops the one that plays), Enter on a row or in the search field plays, Escape stops, leaving the section stops. The volume is a 0 to 100 slider kept in `localStorage` (`character-viewer-web-sound-volume`, 80 by default). The browser plays through a `GainNode`.
