---
date: 2026-12-24
status: accepted
---
# What the load costs, and a worker

**Measured** (real Chromium, CPU slowed 4 times, production build, `PerformanceObserver` long tasks, 3 runs each, from the folder dropped to the first section): Link 4.9 s, of which one task of 3.4 s to 3.5 s; Dizzy 6.4 to 8.0 s, of which one task of 4.4 to 5.9 s. The page does not answer for the whole of that task (the library's `load` and the `JSON.parse` of its result).

**Unthrottled** (node, warm runtime, 3 runs each on a loaded machine, so noisy): `load` of Link 0.35 to 0.42 s, Dizzy 0.6 to 2.0 s. With `load(..., { controllers: false, sounds: false })` (character v0.42.0): JSON of Link 2.24 to 0.55 MB, of Dizzy 3.38 to 0.79 MB; the call is 25 % to 50 % shorter.

**Is the .sff copied twice in JavaScript?** No: it is read once (`readFileAsBytes`) and kept. It is copied into the module's memory by `load`, and again by every `resolveSprites` call, because the module keeps nothing between calls: 17 ms for one sprite of Dizzy's 29 MB sheet (36 ms for eight in one call), about 15 ms of it the copy. At 4 times, 60 ms per frame decoded. Reported for the library: keep the sheet in memory after a first call, or give it a handle.

**Decision.** A worker would not shorten the wait: it would keep the page answering (a spinner that turns, a drop zone that takes a click) during 3 to 6 s at 4 times, at the price of a second WASM instance (6 MB compiled again), the bytes of the folder moved to it, and a character moved back. A lighter `load` would shorten it by a quarter to a half, but every consumer of a state's controllers (Checks, the moves of Commands and their sounds, the timing of a move) would then read them with `loadState` or a second `load`. Neither is done here; the lighter `load` is the better first step (smaller, no second instance), and the worker comes after it if the freeze still matters.
