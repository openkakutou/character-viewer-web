import type { Controller } from "./types.ts";

export interface TriggerConditions {
  /** Lines that must all hold, whatever the group. */
  all: string[];
  /** The controller runs when every line of one group holds. A group of no line always holds; no group at all never does. */
  groups: string[][];
}

/**
 * What the trigger lines of a controller are to each other: its `triggerall`,
 * and its groups `trigger1`, `trigger2`... up to the first number that has no
 * line, where Ikemen GO stops. A controller of a `.zss` script has one group,
 * the conditions of the blocks around it.
 */
export function conditionsOf(controller: Controller): TriggerConditions {
  const numbers = controller.triggerNumbers;
  if (numbers === undefined) {
    return { all: [], groups: [controller.triggers] };
  }
  const numbered = (wanted: number): string[] =>
    controller.triggers.filter((_, index) => numbers[index] === wanted);
  const groups: string[][] = [];
  let group = numbered(1);
  while (group.length > 0) {
    groups.push(group);
    group = numbered(groups.length + 1);
  }
  return { all: numbered(0), groups };
}
