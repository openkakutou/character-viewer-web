---
date: 2026-12-25
status: accepted
---
# The module runs in a worker, reads the states alone and keeps the sheet

**Amends:** 036 (the controllers came from a second whole `load`; no worker) and 006 (the `.sff` bytes went from section to section).

**The states alone, light.** `loadControllers` calls `loadStates(def, cns, cmd, stateFiles, { light: true })` (`character` v0.43.0): the state files and nothing else. A controller then has `triggers` and `triggerNumbers`; what the lines are to each other is `conditionsOf`'s (`wasm/trigger-conditions.ts`). Light is right here because this app saves nothing.

**The sheet by a handle.** `loadCharacter` opens the sheet (`openSff`) and gives a `SpriteSheet` back; the sections decode from it, and no section holds the bytes. The shell closes it when another character is shown, when another shell takes the page, and when a character arrives after its dialog was closed; a failed load closes its own. A `SpriteSheet` is a number of the page's own, not the module's handle: the module's start again at 1 when it is made again, and an old number would then close another's sheet.

**The worker.** Decision 036 refused it because five functions, the sheet and the tests would change. With the sheet kept in the module there is one message interface (`CharacterModule.call(name, args, transfer)`, the library's own functions by name) and two implementations: `createInThreadModule` (loads and calls the module where it runs) and `createWorkerModule` (each call a message; the worker runs the first one). The bridge takes the worker when there is a `Worker`, and the in-thread one under jsdom, so the tests kept their shape; the worker's side is 50 lines. The `.sff` is handed over, not copied, and the pixels come back the same way. One module instance, as before. A worker that is lost rejects the calls that wait, and the next call makes another.

```mermaid
flowchart LR
    sections["sections, folder input"] --> bridge["bridge.ts\n(typed results, sheets, batches)"]
    bridge -->|"call(name, args)"| choice{"Worker?"}
    choice -->|browser| client["worker-module.ts"]
    choice -->|jsdom| thread["character-module.ts\n(in this thread)"]
    client -.->|messages| worker["character-worker.ts"]
    worker --> inside["character-module.ts\n(in the worker)"]
    inside --> wasm["character.wasm"]
    thread --> wasm
```

The diagram shows what calls what, and that the module is loaded by the same code on both sides.

**Measured** (production builds, Chromium, the two builds alternated, medians; the machine was shared, load average 15 to 36 on 8 cores: the lengths of tasks and the wall times hold some waiting, so compare the builds and not the absolute values). First number v0.33.0, second what ships. CPU is the main thread's (`Performance.getMetrics` `ThreadTime`); "whole" is the page's process, worker included (`ProcessTime`); "longest" is the longest main thread task.

CPU not slowed, ms (10 runs for the first section, 5 for each opening):

| | Kung Fu Man | Link | Dizzy |
|---|---|---|---|
| Folder to first section, CPU | 660 to 334 | 719 to 325 | 1063 to 451 |
| Folder to first section, whole | 1550 to 1350 | 1630 to 1580 | 2150 to 1830 |
| Folder to first section, longest | 864 to 230 | 1210 to 269 | 1426 to 295 |
| Folder to first section, wall time | 1116 to 1149 | 1606 to 1755 | 2117 to 1949 |
| First opening of Commands, CPU | 342 to 168 | 447 to 173 | 687 to 284 |
| First opening of Commands, whole | 610 to 540 | 700 to 580 | 980 to 1040 |
| First opening of Commands, longest | 481 to 180 | 682 to 156 | 1134 to 421 |
| First opening of Checks, CPU | 296 to 76 | 445 to 137 | 627 to 123 |
| First opening of Checks, whole | 550 to 390 | 680 to 520 | 910 to 630 |
| First opening of Checks, longest | 506 to 79 | 869 to 155 | 933 to 164 |

CPU slowed 4 times, ms (6 runs, 3 for each opening):

| | Kung Fu Man | Link | Dizzy |
|---|---|---|---|
| Folder to first section, CPU | 4015 to 2888 | 3255 to 1909 | 4554 to 2677 |
| Folder to first section, longest | 2234 to 601 | 2610 to 803 | 3975 to 995 |
| First opening of Commands, CPU | 1507 to 881 | 1806 to 882 | 3205 to 1313 |
| First opening of Commands, longest | 1405 to 565 | 1688 to 530 | 3099 to 750 |
| First opening of Checks, CPU | 1216 to 376 | 1235 to 700 | 2967 to 671 |
| First opening of Checks, longest | 1514 to 192 | 1028 to 467 | 3287 to 640 |

**What the worker adds to the new calls**, in an earlier session (load average 40 to 64, so longer tasks; before the text of the states was read for decision 038), Dizzy, v0.33.0 / new calls in the page / new calls in the worker: CPU of the first section 1049 / 933 / 440 ms, of the opening of Commands 756 / 445 / 193, of Checks 605 / 375 / 121; longest task of the first section at 4 times slower 8255 / 6616 / 1524. The new calls alone left the page stopped for most of the time it was stopped before: that decided the worker.

**What it shows.** Opening Commands or Checks costs the page 76 to 284 ms, against 28 to 144 ms before v0.33.0 (decision 036) and 296 to 687 in it; what is left above the old figure in Commands is mostly the reading of decision 038 (30 to 100 ms). The worker does not make a character come sooner: the wall time to the first section is the same within the noise. Chromium slows the page's thread and not the worker, so at 4 times slower the wall times are flattered, and are not given. The first section still stops the page about 1 s for Dizzy at 4 times slower: reading the files, the JSON and drawing the shell, not taken apart.
