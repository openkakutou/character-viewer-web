// A character's commands as moves: the `[Command]` sections that share a name
// are one move with several inputs (Kung Fu Man's two TripleKFPalm, one with
// x and one with y), each move says which states the file's `[Statedef -1]`
// leads to when it is recognised, and which of three kinds it is.
import type { CommandFile, StateDef } from "../wasm/types.ts";
import { MOTION_ALIASES, numpadOf, parseInput } from "./command-input.ts";
import type { ParsedInput } from "./command-input.ts";

/** Ikemen GO's own time and buffer, `DefaultTime` and `DefaultBufferTime` (src/input.go l.2730-2733, ref 54d4148a). */
const ENGINE_DEFAULT_TIME = 15;
const ENGINE_DEFAULT_BUFFER_TIME = 1;

/**
 * - `move`: something a player does.
 * - `internal`: a command every character carries for the common states: holds, recovery, double taps.
 * - `computer`: a command no key makes (no input) or named for the computer.
 */
export type MoveKind = "move" | "internal" | "computer";

export interface MoveInput {
  /** The input as written in the file. */
  raw: string;
  parsed: ParsedInput;
  /** The ticks the whole input may take. */
  time: number;
  /** The ticks the command stays recognised once done. */
  bufferTime: number;
  /** The directions as numpad digits, facing right. */
  numpad: string;
}

export interface Move {
  name: string;
  kind: MoveKind;
  inputs: MoveInput[];
  /** The states a ChangeState reached when the command is recognised, sorted, a literal number each. */
  states: number[];
}

// Names Ikemen GO appends to every character: data/common.cmd (recovery,
// TagShiftBack, TagShiftFwd, holdfwd, holdback, holdup, holddown). FF and BB
// are the double taps MUGEN's own kfm.cmd marks "Required (do not remove)" for
// the common states' run and hop.
const INTERNAL_NAMES = new Set([
  "recovery",
  "tagshiftback",
  "tagshiftfwd",
  "ff",
  "bb",
]);
const HOLD_NAME = /^hold/i;
const COMPUTER_NAME = /^(ai|cpu)(?![a-z])/i;

function kindOf(name: string, inputs: readonly MoveInput[]): MoveKind {
  const lower = name.toLowerCase();
  if (INTERNAL_NAMES.has(lower) || HOLD_NAME.test(name)) return "internal";
  const hasKeys = inputs.some((input) => input.parsed.steps.length > 0);
  if (!hasKeys || COMPUTER_NAME.test(name)) return "computer";
  return "move";
}

/** `command = "name"` in a trigger, not `command != "name"`; every name in an or of several. */
const COMMAND_TRIGGER = /command\s*(!?=)\s*"([^"]*)"/gi;
const LITERAL_NUMBER = /^-?\d+$/;

function commandNamesIn(trigger: string): string[] {
  const names: string[] = [];
  for (const match of trigger.matchAll(COMMAND_TRIGGER)) {
    if (match[1] === "=") names.push((match[2] ?? "").toLowerCase());
  }
  return names;
}

function statesLedByCommand(
  stateDefs: readonly StateDef[],
): Map<string, Set<number>> {
  const led = new Map<string, Set<number>>();
  for (const stateDef of stateDefs) {
    for (const controller of stateDef.controllers) {
      if (controller.type.toLowerCase() !== "changestate") continue;
      const value = (controller.parameters.value ?? "").trim();
      if (!LITERAL_NUMBER.test(value)) continue;
      for (const trigger of controller.triggers) {
        for (const name of commandNamesIn(trigger)) {
          const states = led.get(name) ?? new Set<number>();
          states.add(Number(value));
          led.set(name, states);
        }
      }
    }
  }
  return led;
}

/**
 * The moves of a command file, in the order of its first `[Command]` of each
 * name. `ownStates` are the character's own states: a `[Statedef -1]` can sit
 * in the `.cns` as well as in the `.cmd`, and both lead to states.
 */
export function buildMoves(
  commandFile: CommandFile,
  ownStates: readonly StateDef[],
): Move[] {
  const defaultTime = commandFile.defaults.time || ENGINE_DEFAULT_TIME;
  const defaultBuffer =
    commandFile.defaults.bufferTime || ENGINE_DEFAULT_BUFFER_TIME;

  const byName = new Map<string, MoveInput[]>();
  for (const command of commandFile.commands) {
    const parsed = parseInput(command.input);
    const input: MoveInput = {
      raw: command.input,
      parsed,
      time: command.time || defaultTime,
      bufferTime: command.bufferTime || defaultBuffer,
      numpad: numpadOf(parsed),
    };
    const inputs = byName.get(command.name) ?? [];
    inputs.push(input);
    byName.set(command.name, inputs);
  }

  const reaching = [
    ...commandFile.states,
    ...ownStates.filter((stateDef) => stateDef.number < 0),
  ];
  const led = statesLedByCommand(reaching);

  const moves: Move[] = [];
  for (const [name, inputs] of byName) {
    const states = [...(led.get(name.toLowerCase()) ?? [])].sort(
      (a, b) => a - b,
    );
    moves.push({ name, kind: kindOf(name, inputs), inputs, states });
  }
  return moves;
}

function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "");
}

function wordMatches(move: Move, word: string): boolean {
  if (wordsOf(move.name).some((candidate) => candidate.startsWith(word))) {
    return true;
  }
  if (move.states.length > 0) {
    if ("state".startsWith(word)) return true;
    if (move.states.some((state) => String(state).startsWith(word))) {
      return true;
    }
  }
  const motion = MOTION_ALIASES[word] ?? word;
  if (/^\d+$/.test(motion)) {
    return move.inputs.some((input) => input.numpad.includes(motion));
  }
  return false;
}

/** Whether a move answers a search: every word typed is the start of a word of its name, of a state it leads to, a motion's usual name or digits found in its directions. */
export function matchesMove(move: Move, query: string): boolean {
  return wordsOf(query).every((word) => wordMatches(move, word));
}
