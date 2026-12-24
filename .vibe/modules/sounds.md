# sounds

**Role:** The Sounds section (backlog item 024). `snd-file.ts` reads a `.snd`'s table and the header of each sound's WAVE data without decoding; `read-file-chunked.ts` reads the file in 4 MB pieces; `sound-decoder.ts` decodes one sound through snd's own WASM build (`public/wasm/snd/`); `sound-references.ts` finds the states whose `PlaySnd` names each sound; `sound-browser.ts` is the section (search, groups built when opened, one player, a volume kept in `localStorage`). See `.vibe/decisions/029-sounds-section-lists-from-the-snd-table-and-decodes-at-the-click.md`.

**Files:** `src/sounds/*.ts`

- `sound-cues.ts` plans which `PlaySnd` a state plays at a plain time or frame and plays them with an animation; `sounds-switch.ts` is the visible switch and the note of what cannot be told. Used by Commands and Animation (decision 030).

`snd-file.ts` reads a WAVE up to its audio (`waveChunks`, `inspectWave`) so the list agrees with snd v0.8.0, which reads a `.snd` as Ikemen GO does: decision 033.
