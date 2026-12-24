// The colouring of a state's source (kit `<wuik-code-field>` tokens): `.zss`
// as character-editor's `scripts/zss-highlight.ts` does (comments from `#`,
// strings, numbers, keywords, and a name directly followed by `{` as a
// controller), and `.cns` or `.cmd` the same way for their own shapes
// (comments from `;`, `[Statedef ...]` headers as keywords, the key before an
// `=` as a controller, strings, numbers). It reads no grammar, only these
// shapes, so a wrong colour never means a wrong script. The tokens always add
// up to the text.
import type { CodeToken } from "@openkakutou/web-ui-kit";

type ZssTokenType =
  | "plain"
  | "comment"
  | "string"
  | "number"
  | "keyword"
  | "controller";

interface ZssToken {
  type: ZssTokenType;
  text: string;
}

const KEYWORDS = new Set([
  "if",
  "else",
  "elseif",
  "switch",
  "case",
  "default",
  "for",
  "while",
  "break",
  "continue",
  "return",
  "var",
  "const",
  "persistent",
  "ignorehitpause",
]);

const IDENTIFIER = /[A-Za-z_$][A-Za-z0-9_$.]*/y;
const NUMBER = /\d+(?:\.\d+)?/y;

function matchAt(pattern: RegExp, text: string, index: number): string | null {
  pattern.lastIndex = index;
  const found = pattern.exec(text);
  return found === null ? null : found[0];
}

function endOfLine(text: string, from: number): number {
  const end = text.indexOf("\n", from);
  return end === -1 ? text.length : end;
}

/** Splits `text` into runs of one kind; joining their texts gives `text` back. */
function zssTokens(text: string): ZssToken[] {
  const tokens: ZssToken[] = [];
  let plainFrom = 0;
  let index = 0;

  function push(type: ZssTokenType, end: number): void {
    if (plainFrom < index) {
      tokens.push({ type: "plain", text: text.slice(plainFrom, index) });
    }
    tokens.push({ type, text: text.slice(index, end) });
    index = end;
    plainFrom = end;
  }

  while (index < text.length) {
    const char = text[index];
    if (char === "#") {
      push("comment", endOfLine(text, index));
      continue;
    }
    if (char === '"') {
      const close = text.indexOf('"', index + 1);
      const lineEnd = endOfLine(text, index);
      const end = close !== -1 && close < lineEnd ? close + 1 : lineEnd;
      push("string", end);
      continue;
    }
    const word = matchAt(IDENTIFIER, text, index);
    if (word !== null) {
      const end = index + word.length;
      if (KEYWORDS.has(word.toLowerCase())) {
        push("keyword", end);
      } else if (text[end] === "{") {
        push("controller", end);
      } else {
        index = end;
      }
      continue;
    }
    const number = matchAt(NUMBER, text, index);
    if (number !== null) {
      push("number", index + number.length);
      continue;
    }
    index++;
  }
  if (plainFrom < text.length) {
    tokens.push({ type: "plain", text: text.slice(plainFrom) });
  }
  return tokens;
}

const KIT_TYPE: Record<ZssTokenType, string | undefined> = {
  plain: undefined,
  comment: "comment",
  string: "string",
  number: "number",
  keyword: "keyword",
  controller: "function",
};

function cnsLineTokens(line: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  const header = /^(\s*)(\[[^\]]*\])(.*)$/.exec(line);
  if (header !== null) {
    if (header[1] !== "") tokens.push({ text: header[1] ?? "" });
    tokens.push({ text: header[2] ?? "", type: "keyword" });
    tokens.push(...cnsLineTokens(header[3] ?? ""));
    return tokens.filter((token) => token.text !== "");
  }
  let rest = line;
  const key = /^(\s*)([A-Za-z_][\w.]*)(\s*=)/.exec(rest);
  if (key !== null) {
    if (key[1] !== "") tokens.push({ text: key[1] ?? "" });
    tokens.push({ text: key[2] ?? "", type: "function" });
    tokens.push({ text: key[3] ?? "" });
    rest = rest.slice(key[0].length);
  }
  let plainFrom = 0;
  let index = 0;
  const push = (type: string, end: number): void => {
    if (plainFrom < index) tokens.push({ text: rest.slice(plainFrom, index) });
    tokens.push({ text: rest.slice(index, end), type });
    index = end;
    plainFrom = end;
  };
  while (index < rest.length) {
    const char = rest.charAt(index);
    if (char === ";") {
      push("comment", rest.length);
    } else if (char === '"') {
      const close = rest.indexOf('"', index + 1);
      push("string", close === -1 ? rest.length : close + 1);
    } else if (/\d/.test(char) && !/[\w.]/.test(rest.charAt(index - 1))) {
      const number = /^\d+(?:\.\d+)?/.exec(rest.slice(index));
      push("number", index + (number?.[0].length ?? 1));
    } else {
      index += 1;
    }
  }
  if (plainFrom < rest.length) tokens.push({ text: rest.slice(plainFrom) });
  return tokens;
}

/** The tokens of a `.cns` or `.cmd` text, line by line. */
function cnsTokens(text: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  text.split("\n").forEach((line, index, lines) => {
    tokens.push(...cnsLineTokens(line));
    if (index < lines.length - 1) tokens.push({ text: "\n" });
  });
  return tokens;
}

export type SourceKind = "cns" | "zss";

export function highlightSource(text: string, kind: SourceKind): CodeToken[] {
  if (kind === "cns") return cnsTokens(text);
  return zssTokens(text).map((token) => {
    const type = KIT_TYPE[token.type];
    return type === undefined
      ? { text: token.text }
      : { text: token.text, type };
  });
}
