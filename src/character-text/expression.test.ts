import { describe, expect, it } from "vitest";
import {
  type Expression,
  type Known,
  UNKNOWN,
  evaluate,
  exactValue,
  isOwn,
  parseExpression,
  readsOf,
  splitArguments,
} from "./expression.ts";

function parsed(text: string): Expression {
  const expression = parseExpression(text);
  if (expression === null) throw new Error(`not parsed: ${text}`);
  return expression;
}

function numberOf(text: string): number | null {
  return exactValue(evaluate(parsed(text), () => null));
}

describe("splitArguments", () => {
  it("cuts at the commas outside parentheses only", () => {
    expect(splitArguments("ceil(ifelse(var(12)<7,7,var(12))), 3")).toEqual([
      "ceil(ifelse(var(12)<7,7,var(12)))",
      "3",
    ]);
    expect(splitArguments("")).toEqual([]);
  });

  it("does not cut at the comma of a redirection, which belongs to what follows", () => {
    expect(splitArguments("enemy, const(data.life)*2, 5+root,fvar(1)")).toEqual(
      ["enemy, const(data.life)*2", "5+root,fvar(1)"],
    );
    expect(splitArguments("helper(3), var(1), p2, life")).toEqual([
      "helper(3), var(1)",
      "p2, life",
    ]);
    expect(splitArguments("var(2), 4")).toEqual(["var(2)", "4"]);
  });
});

describe("the value of an expression that needs nothing of the match", () => {
  it.each([
    ["30", 30],
    ["-5", -5],
    ["2 + 3 * 4", 14],
    ["(2 + 3) * 4", 20],
    // Two integers divide as integers, one decimal is enough for the rest.
    ["7 / 2", 3],
    ["7 / 2.0", 3.5],
    [".5 * 60", 30],
    ["2 ** 3", 8],
    ["floor(3.9)", 3],
    ["ceil(3.1)", 4],
    ["ifelse(1 = 1, 40, 20)", 40],
    ["cond(0, var(1), 20)", 20],
    ["min(3, 5) + max(3, 5)", 8],
    ["!0 && 1", 1],
  ])("%s is %d", (text, value) => {
    expect(numberOf(text)).toBeCloseTo(value, 5);
  });

  it.each([
    "var(1)",
    "40 + random % 10",
    "7 / 0",
    "const(data.attack) * 2",
    "parent, var(3)",
  ])("%s has none", (text) => {
    expect(numberOf(text)).toBeNull();
  });
});

describe("what an expression reads", () => {
  it("names each variable and trigger once, with whose it is", () => {
    expect(
      readsOf(
        parsed(
          "ifelse(var(12) < 7, 7, var(12)) + (parent, fvar(3)) + life / 10 + const(data.attack)",
        ),
      ),
    ).toEqual(["var(12)", "parent, fvar(3)", "life", "const(data.attack)"]);
  });

  it("reads through a helper's redirection, and an axis with its name", () => {
    expect(readsOf(parsed("helper(10371), var(40)"))).toEqual([
      "helper(10371), var(40)",
    ]);
    expect(readsOf(parsed("P2BodyDist X < 40"))).toEqual(["P2BodyDist X"]);
  });

  it("names nothing for plain numbers", () => {
    expect(readsOf(parsed("floor(30 * 1.5)"))).toEqual([]);
  });
});

describe("a condition, by what is known", () => {
  const upTo20 = { low: 0, high: 20, decimal: false };
  const known: Known = (node) => (isOwn(node, "time") ? upTo20 : null);
  function neverTrue(text: string): boolean {
    const value = evaluate(parsed(text), known);
    return value.low === 0 && value.high === 0;
  }

  it.each([
    "Time = 21",
    "time > 20",
    "20 < time",
    "Time = [30, 40]",
    "Time = (20, 40]",
    "Time = 25 && var(1)",
    "Time = 25 || Time = 30",
    "0",
  ])("%s can never be true", (text) => {
    expect(neverTrue(text)).toBe(true);
  });

  it.each([
    "Time = 20",
    "Time >= 20",
    "Time = [20, 40]",
    "Time != 25",
    "!(Time = 25)",
    "Time = 25 || var(1)",
    "Time % 30 = 25",
    "var(1) = 25",
    "parent, Time = 25",
    "movecontact",
  ])("nothing is claimed of %s", (text) => {
    expect(neverTrue(text)).toBe(false);
  });

  it("knows nothing of a name it is not told of", () => {
    expect(evaluate(parsed("life"), known)).toBe(UNKNOWN);
  });
});

describe("the old way to write the element of an animation", () => {
  it("keeps the element, and the comparison that may follow", () => {
    expect(parsed("AnimElem = 5")).toEqual({
      kind: "element",
      element: parsed("5"),
      compared: false,
    });
    expect(parsed("AnimElem = 5, >= 2 && time")).toMatchObject({
      kind: "binary",
      operator: "&&",
      left: { kind: "element", compared: true },
    });
  });
});

describe("what it does not read", () => {
  it.each(["", "1 +", "(1", "var(", "projhit1 = 1, < 10", "a ? b : c"])(
    "gives nothing for %j, and does not throw",
    (text) => {
      expect(parseExpression(text)).toBeNull();
    },
  );

  it("reads attribute lists and quoted names without taking them for variables", () => {
    expect(
      readsOf(parsed('HitDefAttr = SC, NA, SA && command = "QCF_x"')),
    ).toEqual(["HitDefAttr", "command"]);
    expect(readsOf(parsed("statetype != A && movetype = H"))).toEqual([
      "statetype",
      "movetype",
    ]);
  });
});
