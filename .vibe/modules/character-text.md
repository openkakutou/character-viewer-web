# Module: character-text

**Role:** What the text of a character's states says without running it (decision 038): the damage of a state's attacks and why one never comes, where a state goes, what the states do with a command, and which attack can be cancelled into which. Pure functions of `CharacterData` and `StateDef`; no DOM, no text for the reader. Anything not understood is unknown, and nothing is claimed from it.
**Files:** `src/character-text/expression.ts` (read and evaluate an expression with bounds of what is known), `state-attacks.ts`, `command-routes.ts`, `cancels.ts`, `common-states.ts` (the engine's own state numbers)
**Exports:** `parseExpression`, `evaluate`, `readsOf`, `splitArguments`, `readAttacks(character): AttackReader` (`attacksOf(state)`, `pathsOf(state)`), `StateAttack`, `NeverReason`, `StatePath`, `commandUses(states): Map<string, CommandUse>`, `CommandRoute`, `readCancels(states): CancelReader` (`into(state)`, `from(state)`), `Cancel`, `isCommonState`, `isRestState`
**Depends on:** `modules/wasm.md` (types, `conditionsOf`)
