---
date: 2026-12-25
status: accepted
---
# What a move does, read from the character's own text

**Problem.** "My super does no damage: why?" and "which moves can be cancelled into which?" had no answer in Commands: a damage written as an expression was said to be one, "and 1 more HitDef" did not say which, a state with no HitDef stopped there, and a command that goes through a variable (Morrigan, Blair: every command) led nowhere.

**Decision.** `src/character-text/` reads the states without running them. Four parts, each a pure function of the data:

- `expression.ts` reads an expression and answers from what is known: its value when it needs nothing of the match, else the variables it reads; and, given bounds (the time in the state is 0 to 21, say), whether a condition can hold. What it does not understand is unknown, and nothing is claimed from it. Arithmetic is Ikemen GO's (`bytecode.go`, ref 54d4148a).
- `state-attacks.ts`: the HitDef, Projectile and TargetLifeAdd of a state, each with its damage, its triggers and why it never comes; and where the state goes (ChangeState, helpers, the `p1stateno` of a hit or of a ReversalDef), one step. A state number is told when it is written, chosen by an `ifelse`, or a number a condition adds to (four answers at most); else its text is shown.
- `command-routes.ts`: what the states do with a command. A ChangeState that asks for it; or a variable it sets (the player's, or a helper's read through `helper(id), var(n)`) that a ChangeState of every tick waits for: a condition that cannot hold while the variable is 0 and can once it is set.
- `cancels.ts`: the attacks (`movetype = A`) whose number satisfies the `stateno` a way out asks for, straight or through a variable set under such a condition (Kung Fu Man's combo condition), with what the attack must have done (touched, hit).

**"This hit never comes" is said only when the text proves it.** All groups of triggers must be impossible, for one of: a line that is false whatever happens (`0`, `!var(1) >= 2`); an element the animation does not have (`AnimElem = 9` of 6: `animElemTime` is undefined, so the condition is false); a time after the state is gone, when a ChangeState waits for nothing but the end of the animation; no attack box in the animation, or none from the element or the time the hit starts at when the animation is shown once. It needs the animation to be certain, so nothing is said when: the header sets no animation, 0, or an expression; the state, or a state of every tick, has a ChangeAnim; a ChangeAnim is redirected; the number is defined twice or by several files; the opponent can be put in the state (`p2stateno`, TargetState); an `animfreeze` exists; a box could come from elsewhere (`hitdefpersist`, OverrideClsn, a `clsnproxy` helper); the state is a `.zss` script. A tick is left on each side of a time.

**Checked against the engine:** the Ikemen GO nightly, run without a display on copies of its Kung Fu Man (animation 200: 5 elements, 12 ticks, one attack box, in element 3) made to walk to an opponent that does nothing and to repeat state 200, one round each; only the HitDef's `trigger1` differs.

| `trigger1` of the HitDef | The page | The engine: ticks in state 200, opponent's life at the end |
|---|---|---|
| `AnimElem = 3` (as written) | nothing | 922, 0 |
| `Time = 5` | nothing | 916, 0 |
| `AnimElem = 9` | never: 5 elements | 10,944, 1000 |
| `AnimElem = 4` | never: no attack box from there on | 10,944, 1000 |
| `Time = 30` | never: the state ends after 12 ticks | 10,944, 1000 |
| `!var(1) >= 2` | never true | 10,944, 1000 |

The cancels were not checked against a match.

**A variable is not followed when it is a mode** (the computer plays, a stance): set by more than 8 commands, or awaited by more than 10 states. In 31 characters looked at, modes have 14 to 118 states or 10 to 66 commands; Morrigan's and Blair's buffers 8 states and 7 commands at most.

**Limits, said on the page or here.** A cancel is one the text allows: the power, the distance and the command are not weighed. One step only: a state that goes to a state that makes a helper that hits shows "no attack" beside the first, with a link. A hit's damage is as written, before the engine's attack and defence. `ModifyHitDef`, `ModifyProjectile` and a `.zss`'s functions are not read.

**Rejected.** Checks does not list "a command leads to a state with no attack": of 198 such attack states in 30 characters, 154 hit through the state they go to or a helper, and the 44 others mostly go on to a state that goes on itself, or have the name of a guard or a power-up (their code was not read one by one). The hits that never come could be listed there (certain, 15 of 4,293 attacks in 51 characters); left to item 043.
