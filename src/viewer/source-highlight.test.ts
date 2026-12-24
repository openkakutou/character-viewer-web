import { describe, expect, it } from "vitest";
import { highlightSource } from "./source-highlight.ts";

const joined = (tokens: { text: string }[]): string =>
  tokens.map((token) => token.text).join("");

describe("highlightSource: a .cns or .cmd text", () => {
  const text = `[Statedef 200]
type = S ; standing
anim = 200

[State 200, hit]
type = HitDef
value = "x", 12.5
`;

  it("colours the header, the key before =, the number, the string and the comment, and loses no character", () => {
    const tokens = highlightSource(text, "cns");
    expect(joined(tokens)).toBe(text);
    expect(tokens).toContainEqual({ text: "[Statedef 200]", type: "keyword" });
    expect(tokens).toContainEqual({ text: "type", type: "function" });
    expect(tokens).toContainEqual({ text: "; standing", type: "comment" });
    expect(tokens).toContainEqual({ text: "200", type: "number" });
    expect(tokens).toContainEqual({ text: '"x"', type: "string" });
    expect(tokens).toContainEqual({ text: "12.5", type: "number" });
  });

  it("does not take the digits of a word for a number", () => {
    const tokens = highlightSource("var1 = a2b", "cns");
    expect(tokens.filter((token) => token.type === "number")).toEqual([]);
  });
});

describe("highlightSource: a .zss text, as character-editor's own", () => {
  const text = `Statedef 5000 {
  # a comment
  changeState{value: 0}
  if x > 3 {}
}`;

  it("colours comments, keywords, controllers (a name directly before a brace) and numbers", () => {
    const tokens = highlightSource(text, "zss");
    expect(joined(tokens)).toBe(text);
    expect(tokens).toContainEqual({ text: "# a comment", type: "comment" });
    expect(tokens).toContainEqual({ text: "changeState", type: "function" });
    expect(tokens).toContainEqual({ text: "if", type: "keyword" });
    expect(tokens).toContainEqual({ text: "5000", type: "number" });
  });
});
