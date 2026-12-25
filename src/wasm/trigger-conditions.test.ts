import { describe, expect, it } from "vitest";
import { conditionsOf } from "./trigger-conditions.ts";

describe("conditionsOf", () => {
  it("parts the triggerall lines and the numbered groups of a .cns controller", () => {
    const conditions = conditionsOf({
      type: "HitDef",
      triggers: ["a", "b", "c", "d"],
      triggerNumbers: [0, 1, 2, 1],
      parameters: {},
    });

    expect(conditions).toEqual({ all: ["a"], groups: [["b", "d"], ["c"]] });
  });

  it("stops at the first number that has no line, as the engine does, and leaves out a name it does not read", () => {
    const conditions = conditionsOf({
      type: "HitDef",
      triggers: ["a", "b", "c"],
      triggerNumbers: [1, 3, -1],
      parameters: {},
    });

    expect(conditions).toEqual({ all: [], groups: [["a"]] });
  });

  it("gives no group to a .cns controller with no trigger, and one that always holds to a .zss one outside any if", () => {
    const cns = { type: "HitDef", triggers: [], triggerNumbers: [] };
    const zss = { type: "HitDef", triggers: [] };

    expect(conditionsOf({ ...cns, parameters: {} }).groups).toEqual([]);
    expect(conditionsOf({ ...zss, parameters: {} }).groups).toEqual([[]]);
  });
});
