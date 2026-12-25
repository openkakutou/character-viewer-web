---
status: todo
---
# Checks of the damage of a move

## Description
An author whose super does no damage opens Checks and finds nothing: Checks does not look at the HitDef of the states a command leads to. In Commands the line under a move says "Damage by an expression" or "no HitDef in this state" (seen on Mai, `cvsmai`: Super Deadly Ninja Bees), but only for the move the author thinks to open.

## Acceptance Criteria
- [ ] Checks lists the states a command leads to that have no HitDef, or a HitDef with damage 0, grouped by cause, with "See the source"; no line for a move that is not meant to hurt (a throw, a taunt: to be settled against real characters before it is written)
- [ ] "Damage by an expression" shows the expression
- [ ] "(and 1 more HitDef)" says which one, and "See the source" can mark it
- [ ] A state with no HitDef that changes to another state says where it goes (Kyosuke, Super Lightning Upper, state 3100), and a move whose state is chosen in a file the viewer does not follow (Morrigan's QCFx2) opens that file's lines
