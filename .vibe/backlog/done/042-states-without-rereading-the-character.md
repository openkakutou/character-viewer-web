---
status: done
---
# The states' controllers without reading the character again

## Description
Item 041 loads a character without the controllers, and a section that needs them (Animation, In-game preview, Commands, Checks) has the library read the whole character again (Dizzy: 0.55 s of CPU, 2 s at 4 times slower), which costs more than the first load saved for anyone who opens one of them (decision 036). The sheet is also copied into the module at every `resolveSprites` call.

## Acceptance Criteria
- [x] The library gives the controllers of every state of the files in one call that does not read the animations and the sprites again (a `loadStates(bytes, format)` for a whole file, or a `load` option that returns only the states); to ask of `character`, not written here
- [x] The library keeps the `.sff` in memory after a first `resolveSprites` call, or gives a handle (15 ms per call for Dizzy's 29 MB, 60 ms at 4 times slower); to ask of `character`
- [x] The viewer uses both; opening Commands or Checks costs about the parse of the state files; measured as in decision 036
- [x] With those, decide a worker for `load` (Dizzy still blocks the page about 1.2 s at 4 times slower)
- [x] The sounds of a `.zss` HitDef (`hitsound`, `guardsound`) are read by Checks (`zssControllers` keeps only `ChangeState`, `ChangeAnim` and `PlaySnd`)

## Result (2026-12-25, not released)
`character` v0.43.0 gave `loadStates` and `openSff`/`closeSff`; both used, and the module runs in a worker behind one message interface (decision 037, with the table of numbers). Opening Commands or Checks costs the page 76 to 284 ms of CPU (v0.33.0: 296 to 687). The `.zss` HitDef's sounds are read (`zssControllers` keeps HitDef, Projectile, Helper and TargetLifeAdd with all their parameters).

Left: the time until the first section shows is not shorter (reading the files, `load`); about 0.45 s of CPU stays on the page for Dizzy (a task of 1 s at 4 times slower), not taken apart.

## Result (2026-12-25)
v0.34.0, with character v0.43.0 (decision 037). The page spends half to a quarter of the CPU it did on the first opening of a section; its longest freeze on Dizzy goes from 1426 to 295 ms.
