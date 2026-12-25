---
status: todo
---
# The states' controllers without reading the character again

## Description
Item 041 loads a character without the controllers, and a section that needs them (Animation, In-game preview, Commands, Checks) has the library read the whole character again (Dizzy: 0.55 s of CPU, 2 s at 4 times slower), which costs more than the first load saved for anyone who opens one of them (decision 036). The sheet is also copied into the module at every `resolveSprites` call.

## Acceptance Criteria
- [ ] The library gives the controllers of every state of the files in one call that does not read the animations and the sprites again (a `loadStates(bytes, format)` for a whole file, or a `load` option that returns only the states); to ask of `character`, not written here
- [ ] The library keeps the `.sff` in memory after a first `resolveSprites` call, or gives a handle (15 ms per call for Dizzy's 29 MB, 60 ms at 4 times slower); to ask of `character`
- [ ] The viewer uses both; opening Commands or Checks costs about the parse of the state files; measured as in decision 036
- [ ] With those, decide a worker for `load` (Dizzy still blocks the page about 1.2 s at 4 times slower)
- [ ] The sounds of a `.zss` HitDef (`hitsound`, `guardsound`) are read by Checks (`zssControllers` keeps only `ChangeState`, `ChangeAnim` and `PlaySnd`)
