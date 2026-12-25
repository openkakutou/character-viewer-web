import { describe, expect, it } from "vitest";
import type { Controller, StateDef } from "../wasm/types.ts";
import { commandUses } from "./command-routes.ts";

function state(number: number, controllers: Controller[]): StateDef {
  return {
    number,
    type: "S",
    moveType: "I",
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

/** A `.cns` controller: `triggers` are `[number, line]`, 0 for a triggerall. */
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

const QCF = 'command = "QCF_x"';

function usesOf(states: StateDef[], name = "qcf_x") {
  return commandUses(states).get(name);
}

describe("commandUses", () => {
  it("follows a ChangeState of a state of every tick, under the groups that ask for the command", () => {
    const uses = usesOf([
      state(-1, [
        controller(
          "ChangeState",
          [
            [0, "statetype != A"],
            [1, QCF],
            [1, "ctrl"],
            [2, 'command = "other"'],
          ],
          { value: "1000" },
        ),
      ]),
    ]);

    expect(uses).toEqual({
      routes: [
        {
          state: 1000,
          from: null,
          through: null,
          when: [["statetype != A", QCF, "ctrl"]],
        },
      ],
      untold: [],
      readIn: [],
    });
  });

  it("gives both answers of an ifelse, and keeps as written a state it cannot tell", () => {
    const uses = usesOf([
      state(-1, [
        controller("ChangeState", [[1, QCF]], {
          value: "ifelse(power >= 1000, 1010, 1000)",
        }),
        controller("ChangeState", [[1, QCF]], { value: "1000 + var(3)" }),
      ]),
    ]);

    expect(uses?.routes.map((route) => route.state)).toEqual([1010, 1000]);
    expect(uses?.untold).toEqual(["1000 + var(3)"]);
  });

  it("follows a variable the command sets to the ChangeState that waits for it", () => {
    const uses = usesOf([
      state(-2, [controller("VarSet", [[1, QCF]], { "var(40)": "9" })]),
      state(-1, [
        controller(
          "ChangeState",
          [
            [0, "var(40)"],
            [1, 'command = "x"'],
          ],
          { value: "3000" },
        ),
        controller("ChangeState", [[1, "!var(40)"]], { value: "3100" }),
        controller("ChangeState", [[1, "var(40) = 3"]], { value: "3200" }),
        controller("ChangeState", [[1, "var(4)"]], { value: "3300" }),
      ]),
    ]);

    expect(uses?.routes).toEqual([
      {
        state: 3000,
        from: null,
        through: { variable: "var(40)", setIn: -2 },
        when: [["var(40)", 'command = "x"']],
      },
    ]);
    expect(uses?.readIn).toEqual([]);
  });

  it("follows a variable a helper sets for itself, read by the player through the helper", () => {
    const states = [
      state(-2, [
        controller("Helper", [[1, "!numhelper(77)"]], {
          id: "77",
          stateno: "10371",
        }),
      ]),
      state(10371, [controller("VarSet", [[1, QCF]], { v: "40", value: "9" })]),
      state(-1, [
        controller("ChangeState", [[1, "helper(77), var(40)"]], {
          value: "3000",
        }),
        // The player's own variable of that number is another one.
        controller("ChangeState", [[1, "var(40)"]], { value: "3100" }),
      ]),
    ];

    expect(usesOf(states)?.routes).toEqual([
      {
        state: 3000,
        from: null,
        through: { variable: "helper(77), var(40)", setIn: 10371 },
        when: [["helper(77), var(40)"]],
      },
    ]);
  });

  it("does not follow a variable that is a mode of the character: many commands set it, or many states wait for it", () => {
    const names = ["a", "b", "c", "x", "y", "z", "FF", "BB", "qcf_x"];
    const computer = [
      state(-1, [
        ...names.map((name) =>
          controller("VarSet", [[1, `command = "${name}"`]], {
            "var(59)": "1",
          }),
        ),
        controller(
          "ChangeState",
          [
            [0, "var(59)"],
            [1, "random < 50"],
          ],
          {
            value: "200",
          },
        ),
      ]),
    ];
    const stance = [
      state(-1, [
        controller("VarSet", [[1, QCF]], { "var(5)": "1" }),
        ...Array.from({ length: 11 }, (_, index) =>
          controller(
            "ChangeState",
            [
              [0, "var(5)"],
              [1, "ctrl"],
            ],
            {
              value: String(200 + index),
            },
          ),
        ),
      ]),
    ];

    for (const states of [computer, stance]) {
      expect(usesOf(states)).toEqual({ routes: [], untold: [], readIn: [-1] });
    }
  });

  it("says from which state a command read inside a state leads on", () => {
    const uses = usesOf([
      state(200, [controller("ChangeState", [[1, QCF]], { value: "210" })]),
    ]);

    expect(uses?.routes).toMatchObject([
      { state: 210, from: 200, through: null },
    ]);
  });

  it("says where a command is read when it leads to nothing that can be followed", () => {
    const uses = usesOf([
      state(-2, [
        controller("VarSet", [[1, QCF]], { "var(7)": "1" }),
        controller("PlaySnd", [[1, QCF]], { value: "1,0" }),
      ]),
      state(300, [
        controller("VelSet", [[1, "1"]], { x: `ifelse(${QCF}, 3, 1)` }),
      ]),
    ]);

    expect(uses).toEqual({ routes: [], untold: [], readIn: [-2, 300] });
  });

  it("does not take a negation for the command, and knows nothing of one no state reads", () => {
    const states = [
      state(-1, [
        controller("ChangeState", [[1, 'command != "QCF_x"']], {
          value: "1000",
        }),
      ]),
    ];

    expect(usesOf(states)).toBeUndefined();
  });

  it("tells a way once when the same state comes from two lists", () => {
    const every = state(-1, [
      controller("ChangeState", [[1, QCF]], { value: "1000" }),
    ]);

    expect(usesOf([every, { ...every }])?.routes).toHaveLength(1);
  });
});
