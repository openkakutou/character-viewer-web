// What a state does to the opponent, told from the character's own text: the
// damage each of its attacks writes, whether an attack can never come, and the
// states it goes to. Nothing is run: a damage that needs the match is given as
// written with the variables it reads, and "never" is said only when the text
// proves it whatever happens (decision 038 lists what is taken as proof).
import { conditionsOf } from "../wasm/trigger-conditions.ts";
import type {
  Animation,
  CharacterData,
  Controller,
  StateDef,
} from "../wasm/types.ts";
import { isRestState } from "./common-states.ts";
import {
  type Expression,
  type Known,
  evaluate,
  exact,
  exactValue,
  isOwn,
  isTrue,
  parseExpression,
  readsOf,
  splitArguments,
  truth,
} from "./expression.ts";

export type AttackType = "HitDef" | "Projectile" | "TargetLifeAdd";

const ATTACK_TYPES: Readonly<Record<string, AttackType>> = {
  hitdef: "HitDef",
  projectile: "Projectile",
  targetlifeadd: "TargetLifeAdd",
};

/** A number a parameter writes: its text, its value when it needs nothing of the match, else what it reads. */
export interface WrittenNumber {
  text: string;
  value: number | null;
  reads: string[];
}

/** Why an attack never comes. `trigger` and `after` are lines as written. */
export type NeverReason =
  | { kind: "false"; trigger: string }
  | { kind: "element"; trigger: string; animation: number; elements: number }
  | { kind: "time"; trigger: string; animation: number; ticks: number }
  /** No frame of the animation has an attack box, or none from the line `after` on. */
  | { kind: "no-box"; animation: number; after: string | null };

export interface StateAttack {
  type: AttackType;
  /** Its place among the attacks of its type in the state, from 0. */
  index: number;
  /** The damage of a hit; for a `TargetLifeAdd`, the life it adds (a loss is negative). `null` when it is not written. */
  hit: WrittenNumber | null;
  guard: WrittenNumber | null;
  /** As written; `null` when it is not. */
  hitFlag: string | null;
  guardFlag: string | null;
  /** The groups of trigger lines that start it, each with the `triggerall` lines first. */
  when: string[][];
  /** Why it never comes, one reason per group of triggers; `null` when it may. */
  never: NeverReason[] | null;
}

export interface StatePath {
  state: number;
  /** `change`: it changes to it. `helper`: it makes a helper there. `hit`: a hit puts the player there. `counter`: catching the opponent's attack does (a ReversalDef). */
  how: "change" | "helper" | "hit" | "counter";
}

export interface StatePaths {
  states: StatePath[];
  /** State numbers written as an expression that cannot be told. */
  untold: string[];
}

export interface AttackReader {
  attacksOf(state: StateDef): StateAttack[];
  pathsOf(state: StateDef): StatePaths;
}

const nothingKnown: Known = () => null;

function typeOf(controller: Controller): string {
  return controller.type.toLowerCase();
}

function writtenNumber(text: string | undefined): WrittenNumber | null {
  const written = (text ?? "").trim();
  if (written === "") return null;
  const expression = parseExpression(written);
  if (expression === null) return { text: written, value: null, reads: [] };
  const value = exactValue(evaluate(expression, nothingKnown));
  if (value === null) {
    return { text: written, value: null, reads: readsOf(expression) };
  }
  // The engine keeps the whole part (bytecode.go `evalI`).
  return { text: written, value: Math.trunc(value), reads: [] };
}

function writtenFlag(text: string | undefined): string | null {
  const written = (text ?? "").trim();
  return written === "" ? null : written;
}

export interface ToldNumbers {
  numbers: number[];
  /** Whether these are all the numbers it can give. */
  complete: boolean;
}

/** A sum with more answers than this is told as written. */
const MOST_ANSWERS = 4;
const CONDITION = /^(?:=|!=|<|<=|>|>=|&&|\|\||\^\^)$/;
const NOT_TOLD: ToldNumbers = { numbers: [], complete: false };
const YES_OR_NO: ToldNumbers = { numbers: [0, 1], complete: true };

/** The numbers an expression may give, when it writes them: a number, the answers of an `ifelse`, a number a condition adds to (`200 + (Time > 3) * 10`). */
export function numbersOf(expression: Expression): ToldNumbers {
  const value = exactValue(evaluate(expression, nothingKnown));
  if (value !== null) return { numbers: [Math.trunc(value)], complete: true };
  switch (expression.kind) {
    case "range":
    case "element":
      return YES_OR_NO;
    case "unary":
      return expression.operator === "!" ? YES_OR_NO : NOT_TOLD;
    case "binary":
      if (CONDITION.test(expression.operator)) return YES_OR_NO;
      return computedNumbers(expression);
    case "name":
      return chosenNumbers(expression);
    default:
      return NOT_TOLD;
  }
}

/** The answers of an `ifelse`: those that are told, even when the other is not. */
function chosenNumbers(
  expression: Extract<Expression, { kind: "name" }>,
): ToldNumbers {
  const { name, args } = expression;
  if (!/^(ifelse|cond)$/i.test(name) || args?.length !== 3) return NOT_TOLD;
  const answers = args.slice(1).map(numbersOf);
  return {
    numbers: answers.flatMap((answer) => answer.numbers),
    complete: answers.every((answer) => answer.complete),
  };
}

function computedNumbers(
  expression: Extract<Expression, { kind: "binary" }>,
): ToldNumbers {
  const left = numbersOf(expression.left);
  const right = numbersOf(expression.right);
  if (!left.complete || !right.complete) return NOT_TOLD;
  const answers = new Set<number>();
  for (const a of left.numbers) {
    for (const b of right.numbers) {
      const answer = exactValue(
        evaluate(
          { ...expression, left: numberNode(a), right: numberNode(b) },
          nothingKnown,
        ),
      );
      if (answer === null) return NOT_TOLD;
      answers.add(answer);
    }
  }
  if (answers.size > MOST_ANSWERS) return NOT_TOLD;
  return { numbers: [...answers], complete: true };
}

function numberNode(value: number): Expression {
  return { kind: "number", value, decimal: false };
}

/** The numbers in a text, whatever is around them. */
function numbersIn(text: string | undefined): number[] {
  return (text?.match(/\d+/g) ?? []).map(Number);
}

/** What is certain of the animation of a state while the state runs. */
interface CertainAnimation {
  animation: Animation;
  /** The tick the state is gone by, with the end of its animation; `null` when it may stay. */
  leavesAfter: number | null;
  /** Whether each frame is shown once at most. */
  shownOnce: boolean;
  /** Whether an attack box can only be the animation's own, and a hit ends with the state. */
  boxesCertain: boolean;
}

/** What holds for a whole character, looked for once. */
interface CharacterFacts {
  animations: Map<number, Animation | "twice">;
  /** States every tick runs that may change the animation of any state, or whose script is not read whole. */
  animationChangedFromOutside: boolean;
  freezesAnimations: boolean;
  /** States the opponent may be put in: it plays its own animations there. */
  opponentStates: Set<number>;
  /** States several files define. */
  sharedStates: Set<number>;
  boxesCertain: boolean;
}

function factsOf(character: CharacterData): CharacterFacts {
  const animations = new Map<number, Animation | "twice">();
  for (const animation of character.animations) {
    const entry = animations.has(animation.number) ? "twice" : animation;
    animations.set(animation.number, entry);
  }

  const everyTick = [
    ...character.commands.states,
    ...character.stateDefs.filter((state) => state.number < 0),
  ];
  const scripted = (character.states ?? []).some(
    (state) => state.number < 0 && state.parts.some((part) => part.zss),
  );
  const changesAnimation = everyTick.some((state) =>
    state.controllers.some((controller) =>
      typeOf(controller).startsWith("changeanim"),
    ),
  );
  const all = [...character.stateDefs, ...character.commands.states].flatMap(
    (state) => state.controllers,
  );
  const changesAnother = all.some(
    (controller) =>
      typeOf(controller).startsWith("changeanim") &&
      controller.parameters.redirectid !== undefined,
  );

  const opponentStates = new Set<number>();
  for (const controller of all) {
    const puts = [controller.parameters.p2stateno];
    if (typeOf(controller) === "targetstate") {
      puts.push(controller.parameters.value);
    }
    for (const number of puts.flatMap(numbersIn)) opponentStates.add(number);
  }

  const outlives = character.stateDefs.some(
    (state) =>
      state.hitDefPersist || state.headerExprs.hitdefpersist !== undefined,
  );
  const otherBoxes = all.some(
    (controller) =>
      typeOf(controller) === "overrideclsn" ||
      controller.parameters.clsnproxy !== undefined,
  );

  return {
    animations,
    animationChangedFromOutside: scripted || changesAnimation || changesAnother,
    freezesAnimations: all.some((controller) =>
      Object.values(controller.parameters).some((value) =>
        /animfreeze/i.test(value),
      ),
    ),
    opponentStates,
    sharedStates: new Set(
      (character.states ?? [])
        .filter((state) => state.parts.length > 1)
        .map((state) => state.number),
    ),
    boxesCertain: !outlives && !otherBoxes,
  };
}

/** Whether the state always leaves when its animation ends: a ChangeState with nothing else to wait for. */
function leavesWithAnimation(state: StateDef): boolean {
  const atTheEnd: Known = (node) => (isOwn(node, "animtime") ? exact(0) : null);
  const holds = (line: string): boolean => {
    const expression = parseExpression(line);
    if (expression === null) return false;
    return isTrue(evaluate(expression, atTheEnd)) === true;
  };
  return state.controllers.some((controller) => {
    if (typeOf(controller) !== "changestate") return false;
    const { all, groups } = conditionsOf(controller);
    return all.every(holds) && groups.some((group) => group.every(holds));
  });
}

function certainAnimation(
  state: StateDef,
  facts: CharacterFacts,
): CertainAnimation | null {
  if (facts.animationChangedFromOutside) return null;
  if (facts.opponentStates.has(state.number)) return null;
  if (facts.sharedStates.has(state.number)) return null;
  // 0 is also what a state that sets no animation has: it keeps the one before.
  if (state.headerExprs.anim !== undefined || state.anim === 0) return null;
  const changes = state.controllers.some((controller) =>
    typeOf(controller).startsWith("changeanim"),
  );
  if (changes) return null;
  const animation = facts.animations.get(state.anim);
  if (animation === undefined || animation === "twice") return null;
  if (animation.frames.length === 0) return null;
  if (animation.frames.some((frame) => frame.pose !== undefined)) return null;

  const last = animation.frames[animation.frames.length - 1];
  const held = last?.time === -1;
  const odd = animation.frames.some(
    (frame) => frame.time < 0 && frame !== last,
  );
  const leaves =
    !held && !odd && !facts.freezesAnimations && leavesWithAnimation(state);
  const length = animation.frames.reduce((sum, frame) => sum + frame.time, 0);
  return {
    animation,
    leavesAfter: leaves ? length : null,
    shownOnce: leaves || (held && !odd && !facts.freezesAnimations),
    boxesCertain: facts.boxesCertain,
  };
}

function knownElements(count: number): Known {
  return (node) => {
    if (node.kind === "element") {
      const element = exactValue(evaluate(node.element, nothingKnown));
      return element !== null && element > count ? truth(false) : null;
    }
    const now = node.args?.[0];
    if (!isOwn(node, "animelemno") || now === undefined) return null;
    if (exactValue(evaluate(now, nothingKnown)) !== 0) return null;
    return { low: 1, high: count, decimal: false };
  };
}

function knownTime(leavesAfter: number): Known {
  // A tick more than the animation, not to depend on which of the two moves first.
  const bounds = { low: 0, high: leavesAfter + 1, decimal: false };
  return (node) =>
    isOwn(node, "time") || isOwn(node, "statetime") ? bounds : null;
}

function neverTrue(expression: Expression, known: Known): boolean {
  return isTrue(evaluate(expression, known)) === false;
}

/** Why a trigger line can never hold, or `null`. */
function neverHolds(
  line: string,
  certain: CertainAnimation | null,
): NeverReason | null {
  const expression = parseExpression(line);
  if (expression === null) return null;
  if (neverTrue(expression, nothingKnown)) {
    return { kind: "false", trigger: line };
  }
  if (certain === null) return null;
  const animation = certain.animation.number;
  const elements = certain.animation.frames.length;
  if (neverTrue(expression, knownElements(elements))) {
    return { kind: "element", trigger: line, animation, elements };
  }
  const ticks = certain.leavesAfter;
  if (ticks !== null && neverTrue(expression, knownTime(ticks))) {
    return { kind: "time", trigger: line, animation, ticks };
  }
  return null;
}

/** The first element, or the first tick, at which a trigger line can hold; `null` when it says neither. */
function startOf(
  expression: Expression,
): { element: number } | { tick: number } | null {
  if (expression.kind === "element") {
    const element = exactValue(evaluate(expression.element, nothingKnown));
    return element === null || expression.compared ? null : { element };
  }
  if (expression.kind !== "binary") return null;
  const { operator, left, right } = expression;
  if (!["=", ">=", ">"].includes(operator)) return null;
  if (left.kind !== "name" || !isOwn(left, "time")) return null;
  const tick = exactValue(evaluate(right, nothingKnown));
  return tick === null ? null : { tick };
}

/** Why a hit that starts under these lines meets no attack box, or `null` when it may meet one. */
function neverBoxed(
  lines: readonly string[],
  certain: CertainAnimation,
): NeverReason | null {
  if (!certain.boxesCertain) return null;
  const { frames, number: animation } = certain.animation;
  if (frames.every((frame) => frame.clsn1.length === 0)) {
    return { kind: "no-box", animation, after: null };
  }
  if (!certain.shownOnce) return null;
  for (const line of lines) {
    const expression = parseExpression(line);
    const start = expression === null ? null : startOf(expression);
    if (start === null) continue;
    let end = 0;
    const boxToCome = frames.some((frame, index) => {
      end = frame.time === -1 ? Number.POSITIVE_INFINITY : end + frame.time;
      if (frame.clsn1.length === 0) return false;
      // A tick more, not to depend on which of the state and its animation moves first.
      return "element" in start
        ? index + 1 >= start.element
        : end + 1 >= start.tick;
    });
    if (!boxToCome) return { kind: "no-box", animation, after: line };
  }
  return null;
}

/** Why a controller never runs (for a HitDef: or never meets a box), one reason per group; `null` when it may. */
function neverRuns(
  controller: Controller,
  certain: CertainAnimation | null,
): NeverReason[] | null {
  // A script's own functions and loops are not read: nothing is certain there.
  if (controller.triggerNumbers === undefined) return null;
  const { all, groups } = conditionsOf(controller);
  for (const line of all) {
    const reason = neverHolds(line, certain);
    if (reason !== null) return [reason];
  }
  if (groups.length === 0) return null;
  const reasons = new Map<string, NeverReason>();
  for (const group of groups) {
    let reason: NeverReason | null = null;
    for (const line of group) reason ??= neverHolds(line, certain);
    if (certain !== null && typeOf(controller) === "hitdef") {
      reason ??= neverBoxed([...all, ...group], certain);
    }
    if (reason === null) return null;
    reasons.set(JSON.stringify(reason), reason);
  }
  return [...reasons.values()];
}

/** Reads the attacks and the ways out of a character's states; what holds for the whole character is looked for once. */
export function readAttacks(character: CharacterData): AttackReader {
  const facts = factsOf(character);

  function attacksOf(state: StateDef): StateAttack[] {
    const certain = certainAnimation(state, facts);
    const counts = { HitDef: 0, Projectile: 0, TargetLifeAdd: 0 };
    const attacks: StateAttack[] = [];
    for (const controller of state.controllers) {
      const type = ATTACK_TYPES[typeOf(controller)];
      if (type === undefined) continue;
      const { parameters } = controller;
      const damage = type === "TargetLifeAdd" ? "value" : "damage";
      const [hit, guard] = splitArguments(parameters[damage]);
      const { all, groups } = conditionsOf(controller);
      attacks.push({
        type,
        index: counts[type],
        hit: writtenNumber(hit),
        guard: writtenNumber(guard),
        hitFlag: writtenFlag(parameters.hitflag),
        guardFlag: writtenFlag(parameters.guardflag),
        when: groups.map((group) => [...all, ...group]),
        never: neverRuns(controller, certain),
      });
      counts[type] += 1;
    }
    return attacks;
  }

  function pathsOf(state: StateDef): StatePaths {
    const states: StatePath[] = [];
    const untold = new Set<string>();
    const add = (text: string | undefined, how: StatePath["how"]): void => {
      const written = (text ?? "").trim();
      if (written === "") return;
      const expression = parseExpression(written);
      const told = expression === null ? NOT_TOLD : numbersOf(expression);
      if (!told.complete) untold.add(written);
      for (const number of told.numbers) {
        if (number === state.number || isRestState(number)) continue;
        const known = states.some(
          (path) => path.state === number && path.how === how,
        );
        if (!known) states.push({ state: number, how });
      }
    };
    for (const controller of state.controllers) {
      if (neverRuns(controller, null) !== null) continue;
      const { parameters } = controller;
      switch (typeOf(controller)) {
        case "changestate":
          add(parameters.value, "change");
          break;
        case "helper":
          add(parameters.stateno, "helper");
          break;
        case "hitdef":
          add(parameters.p1stateno, "hit");
          break;
        case "reversaldef":
          add(parameters.p1stateno, "counter");
      }
    }
    return { states, untold: [...untold] };
  }

  return { attacksOf, pathsOf };
}
