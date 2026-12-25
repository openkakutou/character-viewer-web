// A trigger or parameter expression of a `.cns`, `.cmd` or `.zss`, read far
// enough to tell three things from the text alone: its value when it needs
// nothing of the match, the variables it reads when it does, and whether a
// condition can never be true given bounds of what is known (the state's time,
// say). What it does not understand it gives up on (`null`, or an unknown
// value): nothing is ever claimed from it.
//
// The arithmetic is Ikemen GO's (src/bytecode.go, ref 54d4148a): two integers
// divide as integers, a division by zero has no value.

export type Expression =
  | { kind: "number"; value: number; decimal: boolean }
  | { kind: "string"; text: string }
  /** A trigger, a variable or a function, as written; `redirection` is whose it is (`parent`, `helper(10371)`). */
  | {
      kind: "name";
      name: string;
      args: Expression[] | null;
      text: string;
      redirection: string | null;
    }
  /** `AnimElem = N`: the element of the state's animation; `compared` when a comparison of how long ago it came follows (`, >= 2`). */
  | { kind: "element"; element: Expression; compared: boolean }
  | { kind: "unary"; operator: string; operand: Expression }
  | {
      kind: "binary";
      operator: string;
      left: Expression;
      right: Expression;
    }
  /** `value = [low, high]`; a parenthesis in place of a bracket leaves the bound out. */
  | {
      kind: "range";
      operator: string;
      value: Expression;
      low: Expression;
      high: Expression;
      lowOpen: boolean;
      highOpen: boolean;
    };

/** What is known of a value: it is from `low` to `high`, and a whole number unless `decimal`. */
export interface Bounds {
  low: number;
  high: number;
  decimal: boolean;
}

export const UNKNOWN: Bounds = {
  low: Number.NEGATIVE_INFINITY,
  high: Number.POSITIVE_INFINITY,
  decimal: true,
};

const TRUE_OR_FALSE: Bounds = { low: 0, high: 1, decimal: false };

/** Whose trigger the one after the comma is (compiler.go `expValue`). */
const REDIRECTIONS = new Set([
  "parent",
  "root",
  "helper",
  "target",
  "partner",
  "enemy",
  "enemynear",
  "p2",
  "player",
  "playerid",
  "playerindex",
  "helperindex",
  "stateowner",
]);

/** A text that ends with a redirection: the comma after it is the redirection's. */
const ENDS_WITH_REDIRECTION = /(?:^|[^\w.$])([a-z]\w*)\s*(?:\([^()]*\)\s*)?$/i;

function endsWithRedirection(text: string): boolean {
  const word = text.match(ENDS_WITH_REDIRECTION)?.[1];
  return word !== undefined && REDIRECTIONS.has(word.toLowerCase());
}

/** The parts of a parameter (`damage = hit, guard`), cut at the commas outside parentheses that separate them. */
export function splitArguments(text: string | undefined): string[] {
  if (text === undefined || text.trim() === "") return [];
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char !== "," || depth > 0) continue;
    const part = text.slice(start, index);
    if (endsWithRedirection(part)) continue;
    parts.push(part.trim());
    start = index + 1;
  }
  parts.push(text.slice(start).trim());
  return parts;
}

interface Token {
  kind: "number" | "word" | "string" | "sign" | "end";
  text: string;
  start: number;
  end: number;
}

const TOKEN =
  /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)|([$A-Za-z_][\w.$]*)|"([^"]*)"|(\*\*|:=|!=|>=|<=|&&|\|\||\^\^|[-+*/%=<>!~&|^()[\],]))/y;

function tokensOf(text: string): Token[] | null {
  const tokens: Token[] = [];
  const end = text.trimEnd().length;
  let at = 0;
  while (at < end) {
    TOKEN.lastIndex = at;
    const match = TOKEN.exec(text);
    if (match === null) return null;
    const [whole, number, word, string, sign] = match;
    const last = at + whole.length;
    const start = last - whole.trimStart().length;
    if (number !== undefined) {
      tokens.push({ kind: "number", text: number, start, end: last });
    } else if (word !== undefined) {
      tokens.push({ kind: "word", text: word, start, end: last });
    } else if (string !== undefined) {
      tokens.push({ kind: "string", text: string, start, end: last });
    } else {
      tokens.push({ kind: "sign", text: sign ?? "", start, end: last });
    }
    at = last;
  }
  return tokens;
}

/** Triggers followed by an axis: `P2BodyDist X`. */
const AXIS = /^[xyz]$/i;

/** Triggers compared with a letter or a word that is not a trigger: `StateType = A`. */
const COMPARED_WITH_WORDS =
  /^(p2|p1)?(prev)?(statetype|movetype|physics)$|^teammode$|^hitdefattr$/i;

/** From the loosest to the tightest; `**` is apart, it binds to the right. */
const BINARY_LEVELS: readonly (readonly string[])[] = [
  ["||"],
  ["^^"],
  ["&&"],
  ["|"],
  ["^"],
  ["&"],
  ["=", "!=", ":="],
  ["<", "<=", ">", ">="],
  ["+", "-"],
  ["*", "/", "%"],
];

/** Thrown inside the reader and caught by `parseExpression`: the text is not understood. */
class NotUnderstood extends Error {}

class Reader {
  private at = 0;

  private readonly text: string;
  private readonly tokens: readonly Token[];

  constructor(text: string, tokens: readonly Token[]) {
    this.text = text;
    this.tokens = tokens;
  }

  read(): Expression {
    const expression = this.binary(0);
    if (this.next().kind !== "end") throw new NotUnderstood();
    return expression;
  }

  private next(ahead = 0): Token {
    const end = this.text.length;
    return (
      this.tokens[this.at + ahead] ?? { kind: "end", text: "", start: end, end }
    );
  }

  private isSign(sign: string, ahead = 0): boolean {
    const token = this.next(ahead);
    return token.kind === "sign" && token.text === sign;
  }

  private take(sign: string): void {
    if (!this.isSign(sign)) throw new NotUnderstood();
    this.at += 1;
  }

  private binary(level: number): Expression {
    const operators = BINARY_LEVELS[level];
    if (operators === undefined) return this.power();
    let left = this.binary(level + 1);
    while (
      this.next().kind === "sign" &&
      operators.includes(this.next().text)
    ) {
      const operator = this.next().text;
      this.at += 1;
      left = this.afterOperator(left, operator, level);
    }
    return left;
  }

  private afterOperator(
    left: Expression,
    operator: string,
    level: number,
  ): Expression {
    const equality = operator === "=" || operator === "!=";
    if (
      equality &&
      left.kind === "name" &&
      COMPARED_WITH_WORDS.test(left.name)
    ) {
      const text = this.words(left.name);
      return {
        kind: "binary",
        operator,
        left,
        right: { kind: "string", text },
      };
    }
    const isElement =
      operator === "=" &&
      left.kind === "name" &&
      left.redirection === null &&
      left.name.toLowerCase() === "animelem";
    if (isElement) return this.element();
    if (equality) {
      const range = this.range(left, operator);
      if (range !== null) return range;
    }
    return { kind: "binary", operator, left, right: this.binary(level + 1) };
  }

  /** What a state type or an attribute is compared with: `A`, or `SC, NA, SA`. */
  private words(name: string): string {
    const start = this.next().start;
    let end = start;
    const list = name.toLowerCase() === "hitdefattr";
    while (this.next().kind === "word") {
      end = this.next().end;
      this.at += 1;
      if (!list || !this.isSign(",") || this.next(1).kind !== "word") break;
      this.at += 1;
    }
    if (end === start) throw new NotUnderstood();
    return this.text.slice(start, end);
  }

  private element(): Expression {
    const element = this.unary();
    const compared = this.isSign(",");
    if (compared) {
      this.at += 1;
      if (!["=", "!=", "<", "<=", ">", ">="].includes(this.next().text)) {
        throw new NotUnderstood();
      }
      this.at += 1;
      this.binary(BINARY_LEVELS.length - 2);
    }
    return { kind: "element", element, compared };
  }

  /** `[low, high]` after an `=`; `null`, nothing taken, when it is not one. */
  private range(value: Expression, operator: string): Expression | null {
    const opensWith = this.next().text;
    if (opensWith !== "[" && opensWith !== "(") return null;
    const from = this.at;
    this.at += 1;
    const low = this.binary(0);
    if (!this.isSign(",")) {
      if (opensWith === "[") throw new NotUnderstood();
      this.at = from;
      return null;
    }
    this.at += 1;
    const high = this.binary(0);
    const closesWith = this.next().text;
    if (closesWith !== "]" && closesWith !== ")") throw new NotUnderstood();
    this.at += 1;
    return {
      kind: "range",
      operator,
      value,
      low,
      high,
      lowOpen: opensWith === "(",
      highOpen: closesWith === ")",
    };
  }

  private power(): Expression {
    const left = this.unary();
    if (!this.isSign("**")) return left;
    this.at += 1;
    return { kind: "binary", operator: "**", left, right: this.power() };
  }

  private unary(): Expression {
    const token = this.next();
    if (token.kind === "sign" && ["-", "+", "!", "~"].includes(token.text)) {
      this.at += 1;
      return { kind: "unary", operator: token.text, operand: this.unary() };
    }
    return this.value();
  }

  private value(): Expression {
    const token = this.next();
    if (token.kind === "number") {
      this.at += 1;
      return {
        kind: "number",
        value: Number(token.text),
        decimal: /[.eE]/.test(token.text),
      };
    }
    if (token.kind === "string") {
      this.at += 1;
      return { kind: "string", text: token.text };
    }
    if (token.kind === "word") return this.name();
    this.take("(");
    const inside = this.binary(0);
    this.take(")");
    return inside;
  }

  private name(): Expression {
    const word = this.next();
    this.at += 1;
    const args = this.isSign("(") ? this.args() : null;
    let end = this.tokens[this.at - 1]?.end ?? word.end;

    if (REDIRECTIONS.has(word.text.toLowerCase()) && this.isSign(",")) {
      const redirection = this.text.slice(word.start, end);
      this.at += 1;
      if (this.next().kind !== "word") throw new NotUnderstood();
      const inner = this.name();
      if (inner.kind !== "name") throw new NotUnderstood();
      const whose =
        inner.redirection === null
          ? redirection
          : `${redirection}, ${inner.redirection}`;
      return {
        ...inner,
        redirection: whose,
        text: `${redirection}, ${inner.text}`,
      };
    }

    if (args === null && this.next().kind === "word") {
      if (!AXIS.test(this.next().text)) throw new NotUnderstood();
      end = this.next().end;
      this.at += 1;
    }
    return {
      kind: "name",
      name: word.text,
      args,
      text: this.text.slice(word.start, end),
      redirection: null,
    };
  }

  private args(): Expression[] {
    this.take("(");
    const args: Expression[] = [];
    if (this.isSign(")")) {
      this.at += 1;
      return args;
    }
    args.push(this.binary(0));
    while (this.isSign(",")) {
      this.at += 1;
      args.push(this.binary(0));
    }
    this.take(")");
    return args;
  }
}

/** The expression of a text, or `null` when it is not understood whole, or not written at all. */
export function parseExpression(text: string | undefined): Expression | null {
  if (text === undefined) return null;
  const tokens = tokensOf(text);
  if (tokens === null || tokens.length === 0) return null;
  try {
    return new Reader(text, tokens).read();
  } catch (error) {
    if (error instanceof NotUnderstood) return null;
    throw error;
  }
}

/** Functions of their arguments alone: they read nothing of the match themselves. */
const FUNCTIONS = new Set([
  "ifelse",
  "cond",
  "floor",
  "ceil",
  "abs",
  "min",
  "max",
  "round",
  "clamp",
  "exp",
  "ln",
  "log",
  "sqrt",
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "atan2",
  "pi",
  "e",
]);

/** The variables and triggers an expression reads, as written, each once, in order. */
export function readsOf(expression: Expression): string[] {
  const found: string[] = [];
  const visit = (node: Expression): void => {
    switch (node.kind) {
      case "number":
      case "string":
        return;
      case "element":
        found.push("AnimElem");
        visit(node.element);
        return;
      case "unary":
        visit(node.operand);
        return;
      case "binary":
        visit(node.left);
        visit(node.right);
        return;
      case "range":
        visit(node.value);
        visit(node.low);
        visit(node.high);
        return;
      case "name":
        if (FUNCTIONS.has(node.name.toLowerCase())) {
          for (const arg of node.args ?? []) visit(arg);
          return;
        }
        found.push(node.text);
    }
  };
  visit(expression);
  const seen = new Set<string>();
  return found.filter((text) => {
    const key = text.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function exact(value: number, decimal = false): Bounds {
  if (!Number.isFinite(value)) return UNKNOWN;
  return { low: value, high: value, decimal };
}

export function truth(value: boolean): Bounds {
  return exact(Number(value));
}

/** The value, when it is known exactly. */
export function exactValue(bounds: Bounds): number | null {
  return bounds.low === bounds.high ? bounds.low : null;
}

/** Whether a value counts as true: `null` when it is not known. */
export function isTrue(bounds: Bounds): boolean | null {
  const value = exactValue(bounds);
  if (value !== null) return value !== 0;
  if (bounds.low > 0 || bounds.high < 0) return true;
  return null;
}

/** The comparison of two values, by their bounds: `null` when both answers are possible. */
function compare(
  operator: string,
  left: Bounds,
  right: Bounds,
): boolean | null {
  switch (operator) {
    case "<":
      if (left.high < right.low) return true;
      return left.low >= right.high ? false : null;
    case "<=":
      if (left.high <= right.low) return true;
      return left.low > right.high ? false : null;
    case ">":
      return compare("<", right, left);
    case ">=":
      return compare("<=", right, left);
    default: {
      if (left.high < right.low || left.low > right.high) return false;
      const both = exactValue(left) !== null && exactValue(right) !== null;
      return both ? true : null;
    }
  }
}

function boundsOf(answer: boolean | null): Bounds {
  return answer === null ? TRUE_OR_FALSE : truth(answer);
}

function not(answer: boolean | null): boolean | null {
  return answer === null ? null : !answer;
}

function and(left: boolean | null, right: boolean | null): boolean | null {
  if (left === false || right === false) return false;
  return left === null || right === null ? null : true;
}

function arithmetic(operator: string, left: Bounds, right: Bounds): Bounds {
  const a = exactValue(left);
  const b = exactValue(right);
  if (a === null || b === null) return UNKNOWN;
  const decimal = left.decimal || right.decimal;
  switch (operator) {
    case "+":
      return exact(a + b, decimal);
    case "-":
      return exact(a - b, decimal);
    case "*":
      return exact(a * b, decimal);
    case "/":
      if (decimal) return exact(a / b, true);
      return exact(Math.trunc(a / b), false);
    case "%":
      return exact(a % b, decimal);
    case "**":
      return exact(a ** b, decimal || b < 0);
    default:
      return UNKNOWN;
  }
}

type NameNode = Extract<Expression, { kind: "name" }>;
type ElementNode = Extract<Expression, { kind: "element" }>;

/** What is known of a trigger or a variable (another player's too: see its `redirection`), or of an `AnimElem = N`; `null` for nothing. */
export type Known = (node: NameNode | ElementNode) => Bounds | null;

/** Whether `node` is the state's own trigger of this name (in lower case). */
export function isOwn(node: NameNode | ElementNode, name: string): boolean {
  if (node.kind !== "name" || node.redirection !== null) return false;
  return node.name.toLowerCase() === name;
}

function call(name: string, args: readonly Expression[], known: Known): Bounds {
  const values = args.map((arg) => evaluate(arg, known));
  const [first = UNKNOWN, second = UNKNOWN, third = UNKNOWN] = values;
  const value = exactValue(first);
  switch (name) {
    case "ifelse":
    case "cond": {
      const condition = isTrue(first);
      if (condition !== null) return condition ? second : third;
      return {
        low: Math.min(second.low, third.low),
        high: Math.max(second.high, third.high),
        decimal: second.decimal || third.decimal,
      };
    }
    case "floor":
      return value === null ? UNKNOWN : exact(Math.floor(value), false);
    case "ceil":
      return value === null ? UNKNOWN : exact(Math.ceil(value), false);
    case "abs":
      return value === null ? UNKNOWN : exact(Math.abs(value), first.decimal);
    case "min":
    case "max": {
      const other = exactValue(second);
      if (value === null || other === null || values.length !== 2) {
        return UNKNOWN;
      }
      const chosen =
        name === "min" ? Math.min(value, other) : Math.max(value, other);
      return exact(chosen, first.decimal || second.decimal);
    }
    default:
      return UNKNOWN;
  }
}

/**
 * What can be told of an expression's value from what is known. A condition
 * that can never be true gives exactly 0.
 */
export function evaluate(expression: Expression, known: Known): Bounds {
  switch (expression.kind) {
    case "number":
      return exact(expression.value, expression.decimal);
    case "string":
      return UNKNOWN;
    case "element":
      return known(expression) ?? TRUE_OR_FALSE;
    case "name": {
      const told = known(expression);
      if (told !== null) return told;
      if (expression.redirection !== null) return UNKNOWN;
      return call(expression.name.toLowerCase(), expression.args ?? [], known);
    }
    case "unary": {
      const value = evaluate(expression.operand, known);
      if (expression.operator === "!") return boundsOf(not(isTrue(value)));
      if (expression.operator === "+") return value;
      if (expression.operator === "~") return UNKNOWN;
      return { low: -value.high, high: -value.low, decimal: value.decimal };
    }
    case "range": {
      const value = evaluate(expression.value, known);
      const low = evaluate(expression.low, known);
      const high = evaluate(expression.high, known);
      const above = expression.lowOpen ? ">" : ">=";
      const below = expression.highOpen ? "<" : "<=";
      const inside = and(
        compare(above, value, low),
        compare(below, value, high),
      );
      if (expression.operator === "!=") return boundsOf(not(inside));
      return boundsOf(inside);
    }
    case "binary":
      return binaryValue(expression, known);
  }
}

function binaryValue(
  expression: Extract<Expression, { kind: "binary" }>,
  known: Known,
): Bounds {
  const { operator } = expression;
  const left = evaluate(expression.left, known);
  const right = evaluate(expression.right, known);
  switch (operator) {
    case "&&":
      return boundsOf(and(isTrue(left), isTrue(right)));
    case "||":
      return boundsOf(not(and(not(isTrue(left)), not(isTrue(right)))));
    case "=":
    case "<":
    case "<=":
    case ">":
    case ">=":
      return boundsOf(compare(operator, left, right));
    case "!=":
      return boundsOf(not(compare("=", left, right)));
    default:
      return arithmetic(operator, left, right);
  }
}
