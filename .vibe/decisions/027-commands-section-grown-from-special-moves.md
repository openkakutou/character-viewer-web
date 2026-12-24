---
date: 2026-12-24
status: accepted
---
# The Commands section is the Special moves section grown, not a seventh section

**Context:** Item 025. The `character` library gives the commands of a `.cmd` (`OpenKakutouCharacter.load`'s sixth argument `cmdBytes`, the `commands` field of the character JSON; `loadCmd` for a file alone), pinned at v0.36.0. The Special moves section (item 009) listed every state and played its animation, which is what a command list needs for its "play it beside it" half.

**Decision:** one section, "Commands", in the place of Special moves (`game-mode/command-list.ts`, same stage, same `pause()` handle). Its list has four groups: the moves (open), the commands every character carries and the computer's own (folded), and every state (folded: item 009's list, so nothing that worked is gone). A move shows its inputs drawn, its time and buffer, and the states it leads to; a click plays the animation of the first of them that has one, the others are buttons in its detail. Rejected: a seventh section (two places where a state's animation plays, two stages), and replacing the state list (a state no command reaches could no longer be played).

**Reading an input:** Ikemen GO's `src/input.go` `Command.ReadCommandSymbols` (ref 54d4148a): steps on ",", keys of a step joined by "+" (together) or "|" (either), prefixes `>` `~` `/` `$` `*`, a number after `~` or `/`, directions U D B F L R N and the two-letter diagonals, buttons a b c x y z s d w m. `viewer/command-input.ts` implements the reading and draws it facing right; it does not match inputs. The effect of each sign is `InputBuffer.State` in the same file (l.763 on). The file's `[Remap]` is not applied to the drawing: the buttons are drawn as written, and the section says when the file remaps some. Time and buffer: the command's own, else the file's `[Defaults]`, else Ikemen GO's own 15 and 1 (`input.go` l.2730-2733).

**Kinds:** `internal` are the names Ikemen GO appends to every character (`data/common.cmd`: recovery, TagShiftBack, TagShiftFwd, holdfwd, holdback, holdup, holddown) plus FF and BB (MUGEN's kfm.cmd marks them "Required (do not remove)") and any name starting with "hold". `computer` is a command with no input (only the engine or AssertCommand raises it) or a name starting with "ai" or "cpu". Everything else is a move. A heuristic on names: a character's own `hold_x` is called internal.

**States:** a move leads to the literal `ChangeState value` of every controller of a `[Statedef -1]` (the `.cmd`'s, or the character's own) whose triggers say `command = "name"` (case ignored, not `!=`). An expression is not evaluated and names nothing. When several commands are asked for by one controller, the state shows under each. A state the files read do not define (the `.def`'s `st` files are not read yet, item 033) is named, with nothing to play.

**Encoding:** the library reads text as UTF-8 and replaces other bytes by U+FFFD, so a Shift-JIS `.cmd` (Takuma XIII) came back with runs of replacement characters for names, several alike. `input/legacy-text.ts` reads a `.cmd` that is not valid UTF-8 as Shift-JIS and gives the library UTF-8.
