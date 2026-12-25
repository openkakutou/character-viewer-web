import { describe, expect, it } from "vitest";
import type { Controller, StateDef } from "../wasm/types.ts";
import { readCancels } from "./cancels.ts";

function state(
  number: number,
  controllers: Controller[] = [],
  moveType: StateDef["moveType"] = "A",
): StateDef {
  return {
    number,
    type: "S",
    moveType,
    physics: "S",
    anim: 0,
    ctrl: false,
    powerAdd: 0,
    juggle: 0,
    faceP2: false,
    hitDefPersist: false,
    moveHitPersist: false,
    hitCountPersist: false,
    sprPriority: 0,
    headerExprs: {},
    controllers,
  };
}

function controller(
  type: string,
  triggers: [number, string][],
  parameters: Record<string, string>,
): Controller {
  return {
    type,
    triggers: triggers.map(([, line]) => line),
    triggerNumbers: triggers.map(([number]) => number),
    parameters,
  };
}

const ATTACKS = [state(200), state(210), state(400), state(1000)];

function goesTo(value: string, triggers: [number, string][]): Controller {
  return controller("ChangeState", triggers, { value });
}

describe("readCancels", () => {
  it("gives the attacks a ChangeState of every tick lets go to a state, with what they must have done", () => {
    const cancels = readCancels([
      state(-1, [
        goesTo("1000", [
          [0, 'command = "QCF_x"'],
          [1, "ctrl"],
          [2, "stateno = [200, 299]"],
          [2, "movecontact"],
        ]),
        goesTo("210", [
          [1, "stateno = 200"],
          [1, "movehit"],
        ]),
        goesTo("400", [[1, "stateno = 210 || stateno = 200 && time > 5"]]),
      ]),
      ...ATTACKS,
    ]);

    expect(cancels.into(200)).toEqual([
      { state: 210, needs: "hit" },
      { state: 400, needs: null },
      { state: 1000, needs: "contact" },
    ]);
    expect(cancels.from(1000)).toEqual([
      { state: 200, needs: "contact" },
      { state: 210, needs: "contact" },
    ]);
    expect(cancels.into(1000)).toEqual([]);
  });

  it("follows the variable of a combo condition, set for some states and asked for by the others", () => {
    const cancels = readCancels([
      state(-1, [
        controller("VarSet", [[1, "1"]], { "var(1)": "0" }),
        controller(
          "VarSet",
          [
            [1, "ctrl"],
            [2, "(stateno = [200, 299]) || stateno = 400"],
            [2, "stateno != 210"],
            [2, "movecontact"],
          ],
          { "var(1)": "1" },
        ),
        goesTo("1000", [
          [0, 'command = "QCF_x"'],
          [1, "var(1)"],
        ]),
      ]),
      ...ATTACKS,
    ]);

    expect(cancels.from(1000)).toEqual([
      { state: 200, needs: "contact" },
      { state: 400, needs: "contact" },
    ]);
  });

  it("reads a command asked for inside a state", () => {
    const cancels = readCancels([
      state(200, [
        goesTo("210", [
          [1, 'command = "x"'],
          [1, "movecontact"],
        ]),
        goesTo("400", [[1, "animtime = 0"]]),
      ]),
      state(210),
      state(400),
    ]);

    expect(cancels.into(200)).toEqual([{ state: 210, needs: "contact" }]);
  });

  it("does not take for a cancel a way that names no state, one that excludes some, or one from a state that is no attack", () => {
    const cancels = readCancels([
      state(-1, [
        goesTo("1000", [[1, "movecontact"]]),
        goesTo("210", [[1, "stateno != 210"]]),
        goesTo("400", [[1, "stateno = 100"]]),
        goesTo("200", [
          [1, "0"],
          [1, "stateno = 210"],
        ]),
      ]),
      state(100, [], "I"),
      ...ATTACKS,
    ]);

    expect(cancels.from(1000)).toEqual([]);
    expect(cancels.from(210)).toEqual([]);
    expect(cancels.from(400)).toEqual([]);
    expect(cancels.from(200)).toEqual([]);
  });

  it("does not follow a state going to itself, and asks the least when several ways lead there", () => {
    const cancels = readCancels([
      state(-1, [
        goesTo("210", [
          [1, "stateno = [200, 210]"],
          [1, "movecontact"],
          [2, "stateno = 200"],
          [2, "time > 9"],
        ]),
      ]),
      ...ATTACKS,
    ]);

    expect(cancels.from(210)).toEqual([{ state: 200, needs: null }]);
  });
});
