import { describe, expect, it } from "vitest";
import { mergeStateDefs, zssControllers } from "./merge-states.ts";
import type { CharacterData, Controller, StateDef, ZssBlock } from "./types.ts";

function stateDef(number: number, overrides: Partial<StateDef> = {}): StateDef {
  return {
    number,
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

function block(
  number: number,
  headerParams: Record<string, string>,
  body = "",
  numberRaw?: string,
): ZssBlock {
  const result: ZssBlock = { kind: "Statedef", number, headerParams, body };
  if (numberRaw !== undefined) result.numberRaw = numberRaw;
  return result;
}

function character(overrides: Partial<CharacterData>): CharacterData {
  return {
    name: "t",
    author: "",
    animations: [],
    sprites: [],
    stateDefs: [],
    palettes: [],
    spriteFile: "",
    animationFile: "",
    soundFile: "",
    commandFile: "",
    constantsFile: "",
    stateFiles: [],
    commands: {
      remap: {},
      defaults: { time: 0, bufferTime: 0 },
      commands: [],
      states: [],
    },
    ...overrides,
  };
}

describe("zssControllers", () => {
  it("reads a ChangeState and a ChangeAnim with a literal value", () => {
    const controllers = zssControllers(
      "changeState{value: 1000}\nchangeAnim{value:200; elem:3}\n",
    );
    expect(controllers).toEqual([
      { type: "ChangeState", triggers: [], parameters: { value: "1000" } },
      {
        type: "ChangeAnim",
        triggers: [],
        parameters: { value: "200", elem: "3" },
      },
    ]);
  });

  it("reads what a hit, a projectile, a helper and a TargetLifeAdd write, names in lower case", () => {
    const controllers = zssControllers(
      `if AnimElem = 3 {
  hitDef{
    attr: S, NA;
    damage: ifelse(var(1) := 2, 30, 20), 5;
    # damage: 99
    hitSound: s5,0;
    p2stateNo: "a;b";
  }
}
projectile{projDamage: 1; damage: 40}
helper{stateNo: 1001; pos: 0,0}
targetLifeAdd{value: -80}
`,
    );
    expect(controllers).toEqual([
      {
        type: "HitDef",
        triggers: ["AnimElem = 3"],
        parameters: {
          attr: "S, NA",
          damage: "ifelse(var(1) := 2, 30, 20), 5",
          hitsound: "s5,0",
          p2stateno: '"a;b"',
        },
      },
      {
        type: "Projectile",
        triggers: [],
        parameters: { projdamage: "1", damage: "40" },
      },
      {
        type: "Helper",
        triggers: [],
        parameters: { stateno: "1001", pos: "0,0" },
      },
      {
        type: "TargetLifeAdd",
        triggers: [],
        parameters: { value: "-80" },
      },
    ]);
  });

  it("reads a PlaySnd with its value as written, a prefix included", () => {
    const controllers = zssControllers(
      "if AnimElem = 5 {\n  playSnd{value: s7000,46; volume: cond(a, 1, 2)}\n}\nplaySnd{value:F5,0}",
    );
    expect(controllers).toEqual([
      {
        type: "PlaySnd",
        triggers: ["AnimElem = 5"],
        parameters: { value: "s7000,46", volume: "cond(a, 1, 2)" },
      },
      { type: "PlaySnd", triggers: [], parameters: { value: "F5,0" } },
    ]);
  });

  it("gives a controller the conditions of the ifs around it, outer first", () => {
    const controllers = zssControllers(
      `if command = "x" && ctrl {
  if statetype = S {
    ChangeState{value: 200}
  }
}
`,
    );
    expect(controllers[0]?.triggers).toEqual([
      'command = "x" && ctrl',
      "statetype = S",
    ]);
  });

  it("gives an else if its own condition and a plain else none, once the first branch is closed", () => {
    const controllers = zssControllers(
      `if command = "a" {
  changeState{value: 1}
} else if command = "b" {
  changeState{value: 2}
} else {
  changeState{value: 3}
}
changeState{value: 4}
`,
    );
    expect(controllers.map((c) => [c.parameters.value, c.triggers])).toEqual([
      ["1", ['command = "a"']],
      ["2", ['command = "b"']],
      ["3", []],
      ["4", []],
    ]);
  });

  it("keeps an expression as written, to be left unevaluated", () => {
    const controllers = zssControllers(
      "changeState{value: cond(power >= 4000, 2502, 2500)}",
    );
    expect(controllers[0]?.parameters.value).toBe(
      "cond(power >= 4000, 2502, 2500)",
    );
  });

  it("leaves out comments and other controllers and the braces they hold", () => {
    const controllers = zssControllers(
      `# changeState{value: 5}
mapSet{map:"a";value:1}
if map(x) = 1 {
  explod{anim: 1001; pos: 0,0}
}
changeState{value: 7}
`,
    );
    expect(controllers).toHaveLength(1);
    expect(controllers[0]?.parameters.value).toBe("7");
    expect(controllers[0]?.triggers).toEqual([]);
  });

  it("is empty for a body with none", () => {
    expect(zssControllers("")).toEqual([]);
  });
});

describe("mergeStateDefs", () => {
  it("keeps the states of the cns entry when no state file was read", () => {
    const merged = mergeStateDefs(
      character({ stateDefs: [stateDef(0), stateDef(200)] }),
    );
    expect(merged.map((s) => s.number).sort((a, b) => a - b)).toEqual([0, 200]);
  });

  it("adds the states of the state files, cns and zss alike, and lets the merged state win over the cns entry's", () => {
    const merged = mergeStateDefs(
      character({
        stateDefs: [stateDef(200, { anim: 1 })],
        states: [
          {
            number: 200,
            parts: [{ file: "a.cns", cns: stateDef(200, { anim: 2 }) }],
          },
          {
            number: 1000,
            parts: [
              {
                file: "b.zss",
                zss: block(1000, {
                  type: "S",
                  movetype: "A",
                  physics: "S",
                  anim: "1000",
                  ctrl: "0",
                }),
              },
            ],
          },
        ],
      }),
    );
    const byNumber = Object.fromEntries(merged.map((s) => [s.number, s]));
    expect(byNumber[200]?.anim).toBe(2);
    expect(byNumber[1000]).toMatchObject({
      number: 1000,
      type: "S",
      moveType: "A",
      physics: "S",
      anim: 1000,
      ctrl: false,
    });
  });

  it("takes the header anim of a zss state as an expression when it is not a number", () => {
    const merged = mergeStateDefs(
      character({
        states: [
          {
            number: 5000,
            parts: [
              { file: "c.zss", zss: block(5000, { anim: "ifelse(a, 1, 2)" }) },
            ],
          },
        ],
      }),
    );
    expect(merged[0]?.headerExprs).toEqual({ anim: "ifelse(a, 1, 2)" });
  });

  it("gives a zss state the ChangeState and ChangeAnim of its body, with their conditions", () => {
    const merged = mergeStateDefs(
      character({
        states: [
          {
            number: -1,
            parts: [
              {
                file: "k.zss",
                zss: block(
                  -1,
                  {},
                  'if command = "x" {\n changeState{value: 200}\n}',
                ),
              },
            ],
          },
        ],
      }),
    );
    const controllers: Controller[] = merged[0]?.controllers ?? [];
    expect(controllers).toEqual([
      {
        type: "ChangeState",
        triggers: ['command = "x"'],
        parameters: { value: "200" },
      },
    ]);
  });

  it("joins the controllers of every part of a negative state", () => {
    const first: Controller = { type: "VarSet", triggers: [], parameters: {} };
    const second: Controller = {
      type: "ChangeState",
      triggers: [],
      parameters: { value: "5" },
    };
    const merged = mergeStateDefs(
      character({
        states: [
          {
            number: -1,
            parts: [
              { file: "a.cns", cns: stateDef(-1, { controllers: [first] }) },
              { file: "b.cmd", cns: stateDef(-1, { controllers: [second] }) },
            ],
          },
        ],
      }),
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]?.controllers).toEqual([first, second]);
  });

  it("leaves out a zss statedef whose number is symbolic, and a function block", () => {
    const merged = mergeStateDefs(
      character({
        states: [
          {
            number: 0,
            parts: [
              { file: "a.zss", zss: block(0, {}, "", "const(StateDizzy)") },
            ],
          },
          {
            number: 0,
            parts: [
              {
                file: "a.zss",
                zss: {
                  kind: "Function",
                  number: 0,
                  headerParams: {},
                  body: "",
                },
              },
            ],
          },
        ],
      }),
    );
    expect(merged).toEqual([]);
  });
});
