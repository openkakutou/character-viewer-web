---
status: todo
---
# Checks of the damage of a move

## Description
An author whose super does no damage opens Checks and finds nothing: Checks does not look at the HitDef of the states a command leads to. In Commands the line under a move says "Damage by an expression" or "no HitDef in this state" (seen on Mai, `cvsmai`: Super Deadly Ninja Bees), but only for the move the author thinks to open.

## Acceptance Criteria
- [ ] Checks lists the states a command leads to that have no HitDef, or a HitDef with damage 0, grouped by cause, with "See the source"; no line for a move that is not meant to hurt (a throw, a taunt: to be settled against real characters before it is written)
- [x] "Damage by an expression" shows the expression
- [x] "(and 1 more HitDef)" says which one, and "See the source" can mark it
- [x] A state with no HitDef that changes to another state says where it goes (Kyosuke, Super Lightning Upper, state 3100), and a move whose state is chosen in a file the viewer does not follow (Morrigan's QCFx2) opens that file's lines

## Result (2026-12-25, not released)
Done in Commands (decision 038): the expression with its value or what it depends on, each attack apart with its source, where a state goes, "This hit never comes" when it is certain (checked against the Ikemen GO nightly on four cases and two controls), a command followed through the variable it sets (Morrigan's QCFx2), and the cancels between attacks.

Run on 30 characters (every 21st `.def` of the collection, read as text by a script): of 1,346 moves, 902 lead to a state straight, 7 through a variable, 23 only from inside a state, 97 are read for something else, 317 by no state. 198 attack states a command leads to have no attack: 154 have one in a state they go to, 44 do not (most go on to a state that goes on itself, some have the name of a guard or a power-up; their code was not read one by one). One hit never comes (Jojo, state 1000, `!var(1) >= 2`).

**Journey of an author on Blair** (`Street Fighter/Blair`, not opened before): "which button does what, and which moves can be cancelled into which?"
1. The list of moves: no state beside any of the 6 buttons nor any motion. Corrected (the variable is followed).
2. A click on `x`: "Its state is chosen in DivineBlair.cmd, System.cns, which the viewer does not follow", nothing plays. Corrected.
3. State 200 opened by hand in "All states": nothing said of it, not even its damage. Corrected (a state has the detail of a move).
4. The cancels: nothing anywhere; one reads `[Statedef -1]` by hand. Corrected ("Can be cancelled into", "Attacks that can be cancelled into it").
5. Left: the list opens on motions with no button (`QBQF`) and 40 helper commands (`back_x`, `rlsx`) hide the six buttons, `x` is the 40th row; the button a motion needs with it (`helper(10371), var(0)`) is in the source and not said, so states 1000, 1010, 1020 of `QCF` are not told apart; there is no view of all the cancels at once.

Left: the first criterion (Checks). A line per command that leads to a state with no attack would accuse good characters; the hits that never come are certain and could be listed (15 of 4,293 attacks in 51 characters).
