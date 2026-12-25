// Which attack can be cut short into which other, as the character's text
// writes it: a ChangeState of every tick that asks for the state the player is
// in (`stateno = [200, 299]`, `movecontact`), straight or by way of a variable
// set under such a condition, and a ChangeState inside an attack that asks for
// a command. The other conditions (the command, the power, a distance) are not
// weighed: a cancel is one the text allows, not one that always works.
import { conditionsOf } from "../wasm/trigger-conditions.ts";
import type { Controller, StateDef } from "../wasm/types.ts";
import {
  type Expression,
  type Known,
  evaluate,
  exact,
  exactValue,
  isOwn,
  isTrue,
  parseExpression,
} from "./expression.ts";
import { numbersOf } from "./state-attacks.ts";

export interface Cancel {
  state: number;
  /** What the attack cut short must have done: touched (hit or guarded), hit, or nothing the text asks for. */
  needs: "contact" | "hit" | null;
}

export interface CancelReader {
  /** The attacks this state can be cut short into. */
  into(state: number): Cancel[];
  /** The attacks that can be cut short into this state. */
  from(state: number): Cancel[];
}

/** A way out of the states its conditions name. */
interface Way {
  to: number;
  conditions: Expression[];
  /** The state it is written in; `null` for the states of every tick, whose conditions name the states. */
  inside: number | null;
  needs: Cancel["needs"];
}

/** A number no state has: a condition that holds for it does not ask for a state. */
const NO_STATE = -999999;

const nothingKnown: Known = () => null;

function inState(number: number): Known {
  return (node) => (isOwn(node, "stateno") ? exact(number) : null);
}

function canHold(conditions: readonly Expression[], known: Known): boolean {
  return conditions.every(
    (condition) => isTrue(evaluate(condition, known)) !== false,
  );
}

/** What is known when the attack has not hit (`hit`), or has not touched at all (`contact`). */
function without(what: "hit" | "contact"): Known {
  const names =
    what === "hit"
      ? ["movehit", "hitcount", "uniqhitcount"]
      : ["movehit", "hitcount", "uniqhitcount", "movecontact", "moveguarded"];
  return (node) => (names.some((name) => isOwn(node, name)) ? exact(0) : null);
}

function needsOf(conditions: readonly Expression[]): Cancel["needs"] {
  if (!canHold(conditions, without("contact"))) {
    return canHold(conditions, without("hit")) ? "contact" : "hit";
  }
  return null;
}

/** The groups of conditions of a controller, without those that can never hold; a line that is not understood is left out. */
function groupsOf(controller: Controller): Expression[][] {
  const { all, groups } = conditionsOf(controller);
  return groups
    .map((group) =>
      [...all, ...group]
        .map(parseExpression)
        .filter((condition) => condition !== null),
    )
    .filter((conditions) => canHold(conditions, nothingKnown));
}

function targetsOf(controller: Controller): number[] {
  if (controller.type.toLowerCase() !== "changestate") return [];
  const value = parseExpression(controller.parameters.value);
  return value === null ? [] : numbersOf(value).numbers;
}

function asksForState(conditions: readonly Expression[]): boolean {
  return !canHold(conditions, inState(NO_STATE));
}

/** The player's own variable `var(N)` a controller sets to something else than 0, as `var(n)`. */
function variableSet(controller: Controller): string | null {
  if (controller.type.toLowerCase() !== "varset") return null;
  for (const [key, text] of Object.entries(controller.parameters)) {
    const named = key.match(/^(f?var)\s*\(\s*(\d+)\s*\)$/);
    if (named === null) continue;
    const value = parseExpression(text);
    const isZero =
      value !== null && exactValue(evaluate(value, nothingKnown)) === 0;
    return isZero ? null : `${named[1]}(${named[2]})`;
  }
  return null;
}

/** The variables a group waits for: it cannot hold while they are 0. */
function variablesAwaited(
  conditions: readonly Expression[],
  variables: Iterable<string>,
): string[] {
  return [...variables].filter((variable) => {
    const unset: Known = (node) => {
      if (node.kind !== "name" || node.redirection !== null) return null;
      const text = node.text.toLowerCase().replace(/\s/g, "");
      return text === variable ? exact(0) : null;
    };
    return !canHold(conditions, unset);
  });
}

function waysOfEveryTick(states: readonly StateDef[]): Way[] {
  const controllers = states.flatMap((state) => state.controllers);
  // The groups that set a variable and ask for a state: a combo condition.
  const combos = new Map<string, Expression[][]>();
  for (const controller of controllers) {
    const variable = variableSet(controller);
    if (variable === null) continue;
    const asking = groupsOf(controller).filter(asksForState);
    if (asking.length === 0) continue;
    combos.set(variable, [...(combos.get(variable) ?? []), ...asking]);
  }

  const ways: Way[] = [];
  for (const controller of controllers) {
    const targets = targetsOf(controller);
    if (targets.length === 0) continue;
    for (const conditions of groupsOf(controller)) {
      const asked = asksForState(conditions)
        ? [conditions]
        : variablesAwaited(conditions, combos.keys())
            .flatMap((variable) => combos.get(variable) ?? [])
            .map((combo) => [...combo, ...conditions]);
      for (const all of asked) {
        for (const to of targets) {
          ways.push({ to, conditions: all, inside: null, needs: needsOf(all) });
        }
      }
    }
  }
  return ways;
}

const ASKS_FOR_COMMAND = /\bcommand\s*=\s*"/i;

function waysInside(state: StateDef): Way[] {
  const ways: Way[] = [];
  for (const controller of state.controllers) {
    if (!controller.triggers.some((line) => ASKS_FOR_COMMAND.test(line))) {
      continue;
    }
    for (const to of targetsOf(controller)) {
      for (const conditions of groupsOf(controller)) {
        const needs = needsOf(conditions);
        ways.push({ to, conditions, inside: state.number, needs });
      }
    }
  }
  return ways;
}

const ASKED: readonly Cancel["needs"][] = [null, "contact", "hit"];

/** One entry per state, in order, with the least that a way asks for. */
function leastAsked(cancels: readonly Cancel[]): Cancel[] {
  const byState = new Map<number, Cancel>();
  for (const cancel of cancels) {
    const known = byState.get(cancel.state);
    const less =
      known === undefined ||
      ASKED.indexOf(cancel.needs) < ASKED.indexOf(known.needs);
    if (less) byState.set(cancel.state, cancel);
  }
  return [...byState.values()].sort((a, b) => a.state - b.state);
}

/** Reads the cancels of a character's states, the `.cmd`'s included. The ways out are read once; which state takes which is told when asked. */
export function readCancels(states: readonly StateDef[]): CancelReader {
  const attacks = new Set(
    states
      .filter((state) => state.number >= 0 && state.moveType === "A")
      .map((state) => state.number),
  );
  let ways: Way[] | null = null;
  function allWays(): Way[] {
    if (ways !== null) return ways;
    ways = [
      ...waysOfEveryTick(states.filter((state) => state.number < 0)),
      ...states
        .filter((state) => attacks.has(state.number))
        .flatMap(waysInside),
    ];
    return ways;
  }

  function takes(way: Way, from: number): boolean {
    if (from === way.to || !attacks.has(from) || !attacks.has(way.to)) {
      return false;
    }
    if (way.inside !== null) return way.inside === from;
    return canHold(way.conditions, inState(from));
  }

  return {
    into(state) {
      const taken = allWays().filter((way) => takes(way, state));
      return leastAsked(
        taken.map((way) => ({ state: way.to, needs: way.needs })),
      );
    },
    from(state) {
      const leading = allWays().filter((way) => way.to === state);
      return leastAsked(
        leading.flatMap((way) =>
          [...attacks]
            .filter((attack) => takes(way, attack))
            .map((attack) => ({ state: attack, needs: way.needs })),
        ),
      );
    },
  };
}
