// Every state of a character, from every state file the `.def` names. The
// library gives the states of the `cns` entry as `stateDefs` and those of the
// `st`, `stN` and `stcommon` files, `.cns` and `.zss` alike, merged the way
// Ikemen GO compiles them as `states` (one part per defining file). The
// viewer's screens read one list of `StateDef`: this makes it, turning a `.zss`
// Statedef into a `StateDef` (its header, and the controllers of its script the
// screens read, with the conditions around them).
import type {
  CharacterData,
  Controller,
  MoveType,
  PhysicsType,
  StateDef,
  StateType,
  ZssBlock,
} from "./types.ts";

const LITERAL_NUMBER = /^-?\d+$/;
/** The controllers of a `.zss` script that the screens read, by lower case name. */
const CONTROLLER_TYPES: Readonly<Record<string, string>> = {
  changestate: "ChangeState",
  changeanim: "ChangeAnim",
  playsnd: "PlaySnd",
  hitdef: "HitDef",
  projectile: "Projectile",
  helper: "Helper",
  targetlifeadd: "TargetLifeAdd",
};
const STATE_TYPES = ["S", "C", "A", "L", "U"];
const MOVE_TYPES = ["A", "I", "H", "U"];
const PHYSICS_TYPES = ["S", "C", "A", "N", "U"];

/** A word of at most the first letter of `value`, upper case, when it is one of `allowed`, else `U`. */
function letterOf(
  value: string | undefined,
  allowed: readonly string[],
): string {
  const letter = (value ?? "").trim().charAt(0).toUpperCase();
  if (allowed.includes(letter)) return letter;
  return "U";
}

/** The end of the block opened at `open` (the index of its `{`): the index of its matching `}`, or the end of the text. */
function matchingBrace(text: string, open: number): number {
  let depth = 0;
  let quote = "";
  for (let index = open; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (quote !== "") {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return text.length;
}

/** The index of the `{` that opens the block of a statement whose text starts at `from`, skipping parentheses and quotes; -1 when there is none. */
function blockOpening(text: string, from: number): number {
  let parens = 0;
  let quote = "";
  for (let index = from; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (quote !== "") {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "(") {
      parens += 1;
    } else if (char === ")") {
      parens -= 1;
    } else if (char === "{" && parens === 0) {
      return index;
    }
  }
  return -1;
}

/** The `name: value` fields of a controller's block, cut at the `;` outside quotes, the names in lower case. */
function parametersOf(block: string): Record<string, string> {
  const parameters: Record<string, string> = {};
  for (const field of block.match(/(?:"[^"]*"|[^;"])+/g) ?? []) {
    const match = field.match(/^\s*([\w.]+)\s*:(?!=)([\s\S]*)$/);
    if (match === null) continue;
    const [, name = "", value = ""] = match;
    parameters[name.toLowerCase()] = value.trim();
  }
  return parameters;
}

/**
 * The controllers of a `.zss` block's script that the screens read (`CONTROLLER_TYPES`), in order,
 * each with the conditions of the `if` and `else if` blocks around it (outer
 * first) as its triggers, so that the screens read them as they read a
 * `.cns` controller. The script is not evaluated: a `value` is the text as
 * written, the effect of an `else` is not its condition's negation, and other
 * controllers are left out.
 */
export function zssControllers(body: string): Controller[] {
  const text = body
    .split(/\r\n|\r|\n/)
    .filter((line) => !line.trim().startsWith("#"))
    .join("\n");
  const controllers: Controller[] = [];
  const scopes: string[][] = [];
  let index = 0;

  while (index < text.length) {
    const char = text.charAt(index);
    if (char === "}") {
      scopes.pop();
      index += 1;
      continue;
    }
    if (char === "{") {
      scopes.push([]);
      index += 1;
      continue;
    }
    const word = text.slice(index).match(/^[A-Za-z_][A-Za-z0-9_]*/)?.[0];
    if (word === undefined) {
      index += 1;
      continue;
    }
    const lower = word.toLowerCase();
    const after = index + word.length;

    if (lower === "if") {
      const open = blockOpening(text, after);
      if (open < 0) break;
      scopes.push([text.slice(after, open).trim()]);
      index = open + 1;
    } else if (lower === "else") {
      const rest = text.slice(after).match(/^\s*if\b/i);
      if (rest === null) {
        index = after;
        continue;
      }
      const conditionStart = after + rest[0].length;
      const open = blockOpening(text, conditionStart);
      if (open < 0) break;
      scopes.push([text.slice(conditionStart, open).trim()]);
      index = open + 1;
    } else if (/^\s*\{/.test(text.slice(after))) {
      const open = text.indexOf("{", after);
      const close = matchingBrace(text, open);
      const type = CONTROLLER_TYPES[lower];
      if (type !== undefined) {
        controllers.push({
          type,
          triggers: scopes.flat(),
          parameters: parametersOf(text.slice(open + 1, close)),
        });
      }
      index = close + 1;
    } else {
      index = after;
    }
  }
  return controllers;
}

function stateDefOfBlock(block: ZssBlock): StateDef | null {
  if (block.kind !== "Statedef") return null;
  if (block.numberRaw !== undefined && block.numberRaw !== "") return null;

  const header = block.headerParams;
  const headerExprs: Record<string, string> = {};
  let anim = 0;
  const animText = (header.anim ?? "").trim();
  if (LITERAL_NUMBER.test(animText)) {
    anim = Number(animText);
  } else if (animText !== "") {
    headerExprs.anim = animText;
  }
  const sprPriority = (header.sprpriority ?? "").trim();

  return {
    number: block.number,
    type: letterOf(header.type, STATE_TYPES) as StateType,
    moveType: letterOf(header.movetype, MOVE_TYPES) as MoveType,
    physics: letterOf(header.physics, PHYSICS_TYPES) as PhysicsType,
    anim,
    ctrl: (header.ctrl ?? "1").trim() !== "0",
    powerAdd: 0,
    juggle: 0,
    faceP2: false,
    hitDefPersist: false,
    moveHitPersist: false,
    hitCountPersist: false,
    sprPriority: LITERAL_NUMBER.test(sprPriority) ? Number(sprPriority) : 0,
    headerExprs,
    controllers: zssControllers(block.body),
  };
}

/**
 * Every state of the character as one `StateDef` each: the states of the `cns`
 * entry, replaced by the merged state of the same number where a state file
 * defines it (Ikemen GO compiles the state files, not the constants file); the
 * controllers of every part of a state with several are joined, the header is
 * the first part's. A `.zss` block with a symbolic number, and a `.zss`
 * function, define no state of their own here.
 */
export function mergeStateDefs(
  character: Pick<CharacterData, "stateDefs" | "states">,
): StateDef[] {
  const byNumber = new Map<number, StateDef>();
  for (const stateDef of character.stateDefs) {
    byNumber.set(stateDef.number, stateDef);
  }

  for (const state of character.states ?? []) {
    const defs: StateDef[] = [];
    for (const part of state.parts) {
      if (part.cns !== undefined) defs.push(part.cns);
      if (part.zss !== undefined) {
        const fromBlock = stateDefOfBlock(part.zss);
        if (fromBlock !== null) defs.push(fromBlock);
      }
    }
    const first = defs[0];
    if (first === undefined) continue;
    byNumber.set(state.number, {
      ...first,
      controllers: defs.flatMap((def) => def.controllers),
    });
  }
  return [...byNumber.values()];
}
