// What the states of a character do with each command: the state a command
// leads to, straight (a ChangeState that asks for it) or by way of a variable
// it sets and a ChangeState waits for (an input buffer), a way on from inside
// a state, or only where it is read. Read from every state file, the `.cmd`'s
// `[Statedef -1]` included.
import { conditionsOf } from "../wasm/trigger-conditions.ts";
import type { Controller, StateDef } from "../wasm/types.ts";
import {
  type Bounds,
  type Expression,
  type Known,
  UNKNOWN,
  evaluate,
  exact,
  exactValue,
  isTrue,
  parseExpression,
} from "./expression.ts";
import { numbersOf } from "./state-attacks.ts";

export interface CommandRoute {
  state: number;
  /** The state it is read in; `null` for the states of every tick (-1, -2, -3), which take it from anywhere their conditions allow. */
  from: number | null;
  /** The variable that carries it, as the ChangeState reads it, and the state that sets it. */
  through: { variable: string; setIn: number } | null;
  /** The groups of conditions of the ChangeState that this command takes part in, the `triggerall` lines first. */
  when: string[][];
}

export interface CommandUse {
  routes: CommandRoute[];
  /** States written as an expression that cannot be told. */
  untold: string[];
  /** The states that read it for something else. */
  readIn: number[];
}

/** `command = "name"`, not `command != "name"`. */
const NAMES_COMMAND = /command/i;
const COMMAND_TRIGGER = /command\s*(!?=)\s*"([^"]*)"/gi;

function commandsIn(text: string): string[] {
  // Most of the thousands of lines of a character name no command.
  if (!NAMES_COMMAND.test(text)) return [];
  const names: string[] = [];
  for (const [, sign, name = ""] of text.matchAll(COMMAND_TRIGGER)) {
    if (sign === "=") names.push(name.toLowerCase());
  }
  return names;
}

function groupsOf(controller: Controller): string[][] {
  const { all, groups } = conditionsOf(controller);
  return groups.map((group) => [...all, ...group]);
}

const SETS_VARIABLE = /^(parent)?var(set|add)$/;

/** A variable a controller sets, and to what. */
function variableSet(
  controller: Controller,
): { name: string; number: number; value: Bounds } | null {
  const { parameters } = controller;
  for (const [key, text] of Object.entries(parameters)) {
    const named = key.match(/^(f?var)\s*\(\s*(\d+)\s*\)$/);
    if (named === null) continue;
    return {
      name: named[1] ?? "var",
      number: Number(named[2]),
      value: boundsOf(text),
    };
  }
  const isFloat = parameters.v === undefined;
  const written = isFloat ? parameters.fv : parameters.v;
  const number = exactValue(boundsOf(written));
  if (number === null) return null;
  return {
    name: isFloat ? "fvar" : "var",
    number,
    value: boundsOf(parameters.value),
  };
}

function boundsOf(text: string | undefined): Bounds {
  const expression = parseExpression(text);
  return expression === null ? UNKNOWN : evaluate(expression, () => null);
}

/** What a command sets, for a ChangeState to wait for. */
interface Setter {
  command: string;
  setIn: number;
  name: string;
  number: number;
  value: Bounds;
  /** The ids of the helpers whose variable it is; `null` for the player's own. */
  helpers: Set<number> | null;
}

/** The ids of the helpers made in each state. */
function helperIds(states: readonly StateDef[]): Map<number, Set<number>> {
  const ids = new Map<number, Set<number>>();
  for (const { controllers } of states) {
    for (const { type, parameters } of controllers) {
      if (type.toLowerCase() !== "helper") continue;
      const state = exactValue(boundsOf(parameters.stateno));
      if (state === null) continue;
      const known = ids.get(state) ?? new Set<number>();
      // A helper that writes no id has 0.
      const id = exactValue(boundsOf(parameters.id)) ?? 0;
      known.add(id);
      ids.set(state, known);
    }
  }
  return ids;
}

function setterOf(
  controller: Controller,
  setIn: number,
  command: string,
  helpers: ReadonlyMap<number, Set<number>>,
): Setter | null {
  const type = controller.type.toLowerCase();
  if (!SETS_VARIABLE.test(type)) return null;
  const set = variableSet(controller);
  if (set === null) return null;
  const forParent = type.startsWith("parent");
  // What is added to is not known: only that it changes.
  const value = type.endsWith("add") ? UNKNOWN : set.value;
  return {
    ...set,
    value,
    command,
    setIn,
    helpers: forParent ? null : (helpers.get(setIn) ?? null),
  };
}

type NameNode = Extract<Expression, { kind: "name" }>;

/** Whether `node` reads the variable a setter sets, whose it is included. */
function reads(node: NameNode, setter: Setter): boolean {
  if (node.name.toLowerCase() !== setter.name) return false;
  const number = node.args?.[0];
  if (number === undefined) return false;
  if (exactValue(evaluate(number, () => null)) !== setter.number) return false;
  if (setter.helpers === null) return node.redirection === null;
  const helper = node.redirection?.match(/^helper\s*(?:\(\s*(\d+)\s*\))?$/i);
  if (helper === null || helper === undefined) return false;
  return helper[1] === undefined || setter.helpers.has(Number(helper[1]));
}

/**
 * How a condition reads a setter's variable when it waits for it: it cannot
 * hold while the variable is 0, and can once it is set. `null` when it does not wait.
 */
function waitsFor(condition: Expression, setter: Setter): string | null {
  let read: string | null = null;
  const as =
    (value: Bounds): Known =>
    (node) => {
      if (node.kind !== "name" || !reads(node, setter)) return null;
      read = node.text;
      return value;
    };
  if (isTrue(evaluate(condition, as(exact(0)))) !== false) return null;
  if (isTrue(evaluate(condition, as(setter.value))) === false) return null;
  return read;
}

function addOnce<Item>(list: Item[], item: Item): void {
  if (!list.includes(item)) list.push(item);
}

/** What becomes of each command (by its name in lower case) some state reads. */
export function commandUses(
  states: readonly StateDef[],
): Map<string, CommandUse> {
  const uses = new Map<string, CommandUse>();
  const useOf = (command: string): CommandUse => {
    const known = uses.get(command);
    if (known !== undefined) return known;
    const made: CommandUse = { routes: [], untold: [], readIn: [] };
    uses.set(command, made);
    return made;
  };

  const helpers = helperIds(states);
  const setters: Setter[] = [];
  for (const { number, controllers } of states) {
    for (const controller of controllers) {
      const asked = new Set(controller.triggers.flatMap(commandsIn));
      const groups = asked.size === 0 ? [] : groupsOf(controller);
      for (const command of asked) {
        const use = useOf(command);
        if (controller.type.toLowerCase() === "changestate") {
          addTargets(use, controller, {
            from: number < 0 ? null : number,
            through: null,
            when: groups.filter((group) =>
              group.some((line) => commandsIn(line).includes(command)),
            ),
          });
          continue;
        }
        const setter = setterOf(controller, number, command, helpers);
        if (setter === null) addOnce(use.readIn, number);
        else setters.push(setter);
      }
      for (const text of Object.values(controller.parameters)) {
        for (const command of commandsIn(text)) {
          addOnce(useOf(command).readIn, number);
        }
      }
    }
  }

  followVariables(states, setters, useOf);
  for (const use of uses.values()) use.routes = onceEach(use.routes);
  return uses;
}

function addTargets(
  use: CommandUse,
  controller: Controller,
  way: Omit<CommandRoute, "state">,
): void {
  // A command in a group the engine never reads (a `trigger3` with no `trigger2`).
  if (way.when.length === 0) return;
  const written = (controller.parameters.value ?? "").trim();
  const expression = parseExpression(written);
  const told =
    expression === null
      ? { numbers: [], complete: false }
      : numbersOf(expression);
  if (!told.complete) addOnce(use.untold, written);
  for (const state of told.numbers) use.routes.push({ state, ...way });
}

/** The same `[Statedef -1]` comes both as the `.cmd`'s and among the character's states. */
function onceEach(routes: readonly CommandRoute[]): CommandRoute[] {
  const byText = new Map(
    routes.map((route) => [JSON.stringify(route), route] as const),
  );
  return [...byText.values()];
}

/** A condition of a ChangeState of every tick that reads a variable. */
interface Waiting {
  controller: Controller;
  /** The group of lines the condition is in. */
  lines: string[];
  condition: Expression;
}

function variableKey(name: string, number: number): string {
  return `${name.toLowerCase()}(${number})`;
}

/** The conditions of the ChangeStates of every tick that read one of `variables`, whoever's they are, by variable. */
function waitingByVariable(
  states: readonly StateDef[],
  variables: ReadonlySet<string>,
): Map<string, Waiting[]> {
  // The same line comes back in dozens of controllers: it is read once.
  const readLines = new Map<string, LineRead>();
  const read = (line: string): LineRead => {
    const known = readLines.get(line);
    if (known !== undefined) return known;
    const keys = variablesIn(line).filter((key) => variables.has(key));
    const condition = keys.length === 0 ? null : parseExpression(line);
    const made = { keys, condition };
    readLines.set(line, made);
    return made;
  };

  const byVariable = new Map<string, Waiting[]>();
  for (const { number, controllers } of states) {
    if (number >= 0) continue;
    for (const controller of controllers) {
      if (controller.type.toLowerCase() !== "changestate") continue;
      for (const lines of groupsOf(controller)) {
        for (const line of lines) {
          const { keys, condition } = read(line);
          if (condition === null) continue;
          for (const key of keys) {
            const waiting = byVariable.get(key) ?? [];
            waiting.push({ controller, lines, condition });
            byVariable.set(key, waiting);
          }
        }
      }
    }
  }
  return byVariable;
}

interface LineRead {
  keys: string[];
  condition: Expression | null;
}

/** The variables a line names, each once. */
function variablesIn(line: string): string[] {
  const keys = new Set<string>();
  for (const [, name = "", number] of line.matchAll(
    /\b(f?var)\s*\(\s*(\d+)\s*\)/gi,
  )) {
    keys.add(variableKey(name, Number(number)));
  }
  return [...keys];
}

/**
 * More commands than these set a variable, or more states than these wait for
 * it, when it is a mode of the character (the computer plays, a stance) and
 * not what one input leaves behind: in the 31 characters looked at, modes have
 * 14 to 118 states or 10 to 66 commands, and the input buffers of Morrigan and
 * Blair, the case this follows, 8 states and 7 commands at most.
 */
const MOST_COMMANDS = 8;
const MOST_STATES = 10;

/** Adds the ways through a variable: the ChangeStates of every tick that wait for what a command sets. */
function followVariables(
  states: readonly StateDef[],
  setters: readonly Setter[],
  useOf: (command: string) => CommandUse,
): void {
  if (setters.length === 0) return;
  const commandsOf = new Map<string, Set<string>>();
  for (const { name, number, command } of setters) {
    const key = variableKey(name, number);
    const commands = commandsOf.get(key) ?? new Set<string>();
    commands.add(command);
    commandsOf.set(key, commands);
  }

  const followed = [...commandsOf].filter(
    ([, commands]) => commands.size <= MOST_COMMANDS,
  );
  const waiting = waitingByVariable(
    states,
    new Set(followed.map(([key]) => key)),
  );

  const ledSame = new Map<string, Led[]>();
  for (const setter of setters) {
    const key = variableKey(setter.name, setter.number);
    const use = useOf(setter.command);
    // The commands of one buffer set the same variable to the same value, in the same state.
    const whose = setter.helpers === null ? "player" : "helper";
    const same = `${key} ${setter.value.low} ${setter.value.high} ${setter.setIn} ${whose}`;
    const led = ledSame.get(same) ?? ledBy(setter, waiting.get(key) ?? []);
    ledSame.set(same, led);
    const targets = new Set(
      led.map(({ controller }) => controller.parameters.value),
    );
    if (led.length === 0 || targets.size > MOST_STATES) {
      addOnce(use.readIn, setter.setIn);
      continue;
    }
    for (const { controller, variable, when } of led) {
      const through = { variable, setIn: setter.setIn };
      addTargets(use, controller, { from: null, through, when });
    }
  }
}

/** A ChangeState that waits for what a setter sets, with the groups of lines that do. */
interface Led {
  controller: Controller;
  variable: string;
  when: string[][];
}

function ledBy(setter: Setter, waiting: readonly Waiting[]): Led[] {
  const led = new Map<Controller, { variable: string; when: string[][] }>();
  for (const { controller, lines, condition } of waiting) {
    const variable = waitsFor(condition, setter);
    if (variable === null) continue;
    const known = led.get(controller) ?? { variable, when: [] };
    addOnce(known.when, lines);
    led.set(controller, known);
  }
  return [...led].map(([controller, way]) => ({ controller, ...way }));
}
