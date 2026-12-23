import type { StateDef } from "../wasm/types.ts";

const LITERAL_NUMBER = /^-?\d+$/;

/**
 * The states that play each animation, where the data says so: a state whose
 * header sets `anim` to a number, or whose `ChangeAnim` controller has a
 * `value` that is a plain number. An animation an expression sets (`ifelse`,
 * a variable) is left out, since nothing here evaluates it. A header `anim` of
 * 0 is left out too: the data does not tell a state that plays animation 0
 * from one that never set it. A `ChangeAnim` to 0 is explicit, so it counts.
 * Each list is in state order, a state once.
 */
export function statesByAnimation(
  stateDefs: readonly StateDef[],
): Map<number, number[]> {
  const found = new Map<number, Set<number>>();
  function note(animation: number, state: number): void {
    const states = found.get(animation) ?? new Set<number>();
    states.add(state);
    found.set(animation, states);
  }

  for (const stateDef of stateDefs) {
    const headerIsLiteral = stateDef.headerExprs.anim === undefined;
    if (headerIsLiteral && stateDef.anim !== 0) {
      note(stateDef.anim, stateDef.number);
    }
    for (const controller of stateDef.controllers) {
      if (controller.type.toLowerCase() !== "changeanim") continue;
      const value = (controller.parameters.value ?? "").trim();
      if (LITERAL_NUMBER.test(value)) note(Number(value), stateDef.number);
    }
  }

  const result = new Map<number, number[]>();
  for (const [animation, states] of found) {
    result.set(
      animation,
      [...states].sort((a, b) => a - b),
    );
  }
  return result;
}
