import { describe, expect, it } from "vitest";
import type { Controller, StateDef } from "../wasm/types.ts";
import { statesByAnimation } from "./animation-states.ts";

function state(overrides: Partial<StateDef>): StateDef {
  return {
    number: 0,
    type: "S",
    moveType: "I",
    physics: "S",
    anim: 0,
    ctrl: true,
    powerAdd: 0,
    juggle: 0,
    faceP2: false,
    hitDefPersist: false,
    moveHitPersist: false,
    hitCountPersist: false,
    sprPriority: 0,
    headerExprs: {},
    controllers: [],
    ...overrides,
  };
}

function changeAnim(value: string): Controller {
  return { type: "ChangeAnim", triggers: ["Time = 0"], parameters: { value } };
}

describe("statesByAnimation", () => {
  it("names the state whose header sets the animation", () => {
    const map = statesByAnimation([state({ number: 200, anim: 200 })]);
    expect(map.get(200)).toEqual([200]);
  });

  it("names the state whose ChangeAnim controller sets a literal animation", () => {
    const map = statesByAnimation([
      state({ number: 1000, anim: 1000, controllers: [changeAnim("1010")] }),
    ]);
    expect(map.get(1010)).toEqual([1000]);
    expect(map.get(1000)).toEqual([1000]);
  });

  it("lists every state that plays an animation, once each and in order", () => {
    const map = statesByAnimation([
      state({ number: 420, anim: 400 }),
      state({ number: 410, anim: 400, controllers: [changeAnim("400")] }),
    ]);
    expect(map.get(400)).toEqual([410, 420]);
  });

  it("leaves out an animation an expression sets, which the data cannot evaluate", () => {
    const map = statesByAnimation([
      state({
        number: 5000,
        anim: 5000,
        headerExprs: { anim: "ifelse(Life < 500, 5000, 5001)" },
        controllers: [changeAnim("ifelse(Time = 0, 5001, 5002)")],
      }),
    ]);
    expect(map.size).toBe(0);
  });

  it("does not take a header anim of 0 as an animation: the data cannot tell it from an unset one", () => {
    const map = statesByAnimation([state({ number: 190, anim: 0 })]);
    expect(map.has(0)).toBe(false);
  });

  it("still takes a ChangeAnim to animation 0, which is explicit", () => {
    const map = statesByAnimation([
      state({ number: 100, controllers: [changeAnim("0")] }),
    ]);
    expect(map.get(0)).toEqual([100]);
  });

  it("reads the controller's type whatever its case", () => {
    const map = statesByAnimation([
      state({
        number: 7,
        controllers: [{ ...changeAnim("30"), type: "changeanim" }],
      }),
    ]);
    expect(map.get(30)).toEqual([7]);
  });
});
