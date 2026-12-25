import { describe, expect, it } from "vitest";
import type {
  Animation,
  CharacterData,
  Controller,
  Frame,
  StateDef,
} from "../wasm/types.ts";
import { type StateAttack, readAttacks } from "./state-attacks.ts";

const BOX = { left: 0, top: -50, right: 40, bottom: 0 };

function frame(time: number, hits = false): Frame {
  return {
    group: 0,
    image: 0,
    x: 0,
    y: 0,
    time,
    flip: "",
    blend: "",
    clsn1: hits ? [BOX] : [],
    clsn2: [],
  };
}

function state(
  number: number,
  controllers: Controller[],
  overrides: Partial<StateDef> = {},
): StateDef {
  return {
    number,
    type: "S",
    moveType: "A",
    physics: "S",
    anim: number,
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
    ...overrides,
  };
}

/** A `.cns` controller: `triggers` are `[number, line]`, 0 for a triggerall. */
function controller(
  type: string,
  triggers: [number, string][],
  parameters: Record<string, string> = {},
): Controller {
  return {
    type,
    triggers: triggers.map(([, line]) => line),
    triggerNumbers: triggers.map(([number]) => number),
    parameters,
  };
}

const LEAVES = controller("ChangeState", [[1, "AnimTime = 0"]], { value: "0" });

/** Animation 200: 4 ticks, 6 with an attack box, 10 without: 20 in all. */
const ANIMATION: Animation = {
  number: 200,
  loopStart: 0,
  frames: [frame(4), frame(6, true), frame(10)],
};

function characterWith(
  stateDefs: StateDef[],
  animations: Animation[] = [ANIMATION],
): CharacterData {
  return {
    name: "",
    author: "",
    animations,
    sprites: [],
    stateDefs,
    palettes: [],
    spriteFile: "",
    animationFile: "",
    soundFile: "",
    commandFile: "",
    commands: {
      remap: {},
      defaults: { time: 0, bufferTime: 0 },
      commands: [],
      states: [],
    },
    constantsFile: "",
    stateFiles: [],
  };
}

function attacksOf(
  controllers: Controller[],
  overrides: Partial<StateDef> = {},
  others: StateDef[] = [],
  animations?: Animation[],
): StateAttack[] {
  const attacking = state(200, controllers, overrides);
  return readAttacks(
    characterWith([attacking, ...others], animations),
  ).attacksOf(attacking);
}

function neverOf(...given: Parameters<typeof attacksOf>) {
  return attacksOf(...given)[0]?.never;
}

const HIT = { damage: "20" };

describe("the damage of a state's attacks", () => {
  it("gives a plain number, on hit and on guard", () => {
    const [attack] = attacksOf([
      controller("HitDef", [[1, "Time = 0"]], { damage: "23, 4" }),
    ]);

    expect(attack).toMatchObject({
      type: "HitDef",
      index: 0,
      hit: { text: "23", value: 23, reads: [] },
      guard: { text: "4", value: 4, reads: [] },
    });
  });

  it("computes an expression that needs nothing of the match, cut to a whole number as the engine does", () => {
    const [attack] = attacksOf([
      controller("HitDef", [[1, "Time = 0"]], { damage: "ceil(30*1.5)+0.9" }),
    ]);

    expect(attack?.hit).toEqual({
      text: "ceil(30*1.5)+0.9",
      value: 45,
      reads: [],
    });
    expect(attack?.guard).toBeNull();
  });

  it("names what an expression reads, commas inside parentheses belonging to it", () => {
    const [attack] = attacksOf([
      controller("HitDef", [[1, "Time = 0"]], {
        damage: "ceil(ifelse(var(12)<7,7,var(12))),2",
      }),
    ]);

    expect(attack?.hit).toEqual({
      text: "ceil(ifelse(var(12)<7,7,var(12)))",
      value: null,
      reads: ["var(12)"],
    });
    expect(attack?.guard?.value).toBe(2);
  });

  it("has none when the HitDef writes none", () => {
    const [attack] = attacksOf([controller("HitDef", [[1, "Time = 0"]])]);

    expect(attack?.hit).toBeNull();
  });

  it("gives every attack apart, each counted among those of its type", () => {
    const attacks = attacksOf([
      controller("HitDef", [[1, "AnimElem = 2"]], { damage: "10" }),
      controller("Projectile", [[1, "AnimElem = 3"]], { damage: "60" }),
      controller("hitdef", [[1, "AnimElem = 3"]], { damage: "12" }),
      controller("TargetLifeAdd", [[1, "Time = 3"]], { value: "-80" }),
      controller("VelSet", [[1, "Time = 3"]], { x: "2" }),
    ]);

    expect(
      attacks.map(({ type, index, hit }) => [type, index, hit?.value]),
    ).toEqual([
      ["HitDef", 0, 10],
      ["Projectile", 0, 60],
      ["HitDef", 1, 12],
      ["TargetLifeAdd", 0, -80],
    ]);
  });
});

describe("a hit that never comes", () => {
  it("waits for an element the animation does not have", () => {
    const never = neverOf([
      controller("HitDef", [[1, "AnimElem = 5"]], HIT),
      LEAVES,
    ]);

    expect(never).toEqual([
      { kind: "element", trigger: "AnimElem = 5", animation: 200, elements: 3 },
    ]);
  });

  it("waits for a time after the state is gone with its animation", () => {
    const never = neverOf([
      controller("HitDef", [[1, "Time = 30"]], HIT),
      LEAVES,
    ]);

    expect(never).toEqual([
      { kind: "time", trigger: "Time = 30", animation: 200, ticks: 20 },
    ]);
  });

  it("has a condition that is never true, whatever happens", () => {
    expect(
      neverOf([
        controller(
          "HitDef",
          [
            [0, "0"],
            [1, "Time = 0"],
          ],
          HIT,
        ),
      ]),
    ).toEqual([{ kind: "false", trigger: "0" }]);
  });

  it("plays an animation with no attack box at all", () => {
    const never = neverOf(
      [controller("HitDef", [[1, "Time = 0"]], HIT)],
      {},
      [],
      [{ ...ANIMATION, frames: [frame(4), frame(6)] }],
    );

    expect(never).toEqual([{ kind: "no-box", animation: 200, after: null }]);
  });

  it("starts after the last attack box of an animation the state does not play twice", () => {
    const never = neverOf([
      controller("HitDef", [[1, "AnimElem = 3"]], HIT),
      LEAVES,
    ]);

    expect(never).toEqual([
      { kind: "no-box", animation: 200, after: "AnimElem = 3" },
    ]);
    expect(
      neverOf([controller("HitDef", [[1, "Time >= 14"]], HIT), LEAVES]),
    ).toEqual([{ kind: "no-box", animation: 200, after: "Time >= 14" }]);
    // The box of element 2 ends at tick 10: a tick apart is too close to tell.
    expect(
      neverOf([controller("HitDef", [[1, "Time = 11"]], HIT), LEAVES]),
    ).toBeNull();
    // Played again, the animation gives its box again.
    expect(
      neverOf([controller("HitDef", [[1, "AnimElem = 3"]], HIT)]),
    ).toBeNull();
  });

  it("needs every group of triggers to be so, and says why for each", () => {
    const one: [number, string][] = [
      [1, "AnimElem = 5"],
      [2, "Time = 5"],
    ];
    const both: [number, string][] = [
      [1, "AnimElem = 5"],
      [2, "Time = 50"],
    ];

    expect(neverOf([controller("HitDef", one, HIT), LEAVES])).toBeNull();
    expect(
      neverOf([controller("HitDef", both, HIT), LEAVES])?.map((r) => r.kind),
    ).toEqual(["element", "time"]);
  });
});

describe("nothing is said of a hit that may come", () => {
  const TOO_FAR = controller("HitDef", [[1, "AnimElem = 5"]], HIT);
  const TOO_LATE = controller("HitDef", [[1, "Time = 30"]], HIT);

  it("in a state whose animation is not certain", () => {
    const changes = controller("ChangeAnim", [[1, "var(1)"]], { value: "201" });

    expect(neverOf([TOO_FAR, changes])).toBeNull();
    expect(neverOf([TOO_FAR], { anim: 0 })).toBeNull();
    expect(
      neverOf([TOO_FAR], { headerExprs: { anim: "200+var(1)" } }),
    ).toBeNull();
    expect(neverOf([TOO_FAR], { anim: 999 })).toBeNull();
    expect(neverOf([TOO_FAR], {}, [], [ANIMATION, ANIMATION])).toBeNull();
    // A state of every tick can change it.
    expect(neverOf([TOO_FAR], {}, [state(-2, [changes])])).toBeNull();
    // The opponent put in this state plays its own animation.
    const throws = controller("HitDef", [[1, "Time = 0"]], {
      p2stateno: "200",
    });
    expect(neverOf([TOO_FAR], {}, [state(800, [throws])])).toBeNull();
  });

  it("when the state may last longer than its animation", () => {
    expect(neverOf([TOO_LATE])).toBeNull();
    const sometimes = controller(
      "ChangeState",
      [
        [1, "AnimTime = 0"],
        [1, "var(3)"],
      ],
      { value: "0" },
    );
    expect(neverOf([TOO_LATE, sometimes])).toBeNull();
    const held = { ...ANIMATION, frames: [frame(4), frame(-1, true)] };
    expect(neverOf([TOO_LATE, LEAVES], {}, [], [held])).toBeNull();
    const freezes = controller("AssertSpecial", [[1, "Time = 2"]], {
      flag: "animfreeze",
    });
    expect(neverOf([TOO_LATE, LEAVES, freezes])).toBeNull();
  });

  it("with no attack box, when the hit can outlive the state", () => {
    const boxless = [{ ...ANIMATION, frames: [frame(4), frame(6)] }];
    const goesOn = state(210, [], { hitDefPersist: true });

    expect(
      neverOf(
        [controller("HitDef", [[1, "Time = 0"]], HIT)],
        {},
        [goesOn],
        boxless,
      ),
    ).toBeNull();
  });

  it("with no attack box, for a projectile: it has its own animation", () => {
    const boxless = [{ ...ANIMATION, frames: [frame(4), frame(6)] }];

    expect(
      neverOf(
        [controller("Projectile", [[1, "Time = 0"]], HIT)],
        {},
        [],
        boxless,
      ),
    ).toBeNull();
  });

  it("when a trigger is not understood, or there is none", () => {
    expect(
      neverOf([controller("HitDef", [[1, "projhit1 = 1, < 10"]], HIT)]),
    ).toBeNull();
    expect(neverOf([controller("HitDef", [], HIT)])).toBeNull();
  });

  it("in a .zss script, whose functions are not read", () => {
    const zss: Controller = {
      type: "HitDef",
      triggers: ["AnimElem = 5"],
      parameters: HIT,
    };

    expect(neverOf([zss])).toBeNull();
  });
});

describe("where a state goes", () => {
  function pathsOf(controllers: Controller[], others: StateDef[] = []) {
    const from = state(200, controllers);
    return readAttacks(characterWith([from, ...others])).pathsOf(from);
  }

  it("names the states it changes to, the helpers it makes and the state a hit puts the player in, each once", () => {
    const paths = pathsOf([
      controller("ChangeState", [[1, "Time = 9"]], { value: "210" }),
      controller("ChangeState", [[1, "Time = 12"]], { value: "210" }),
      controller("Helper", [[1, "Time = 0"]], { stateno: "1001", id: "3" }),
      controller("HitDef", [[1, "Time = 0"]], { p1stateno: "810" }),
      controller("ReversalDef", [[1, "Time = 0"]], { p1stateno: "1510" }),
      controller("Helper", [[1, "Time = 0"]], { stateno: "90000" }),
    ]);

    expect(paths).toEqual({
      states: [
        { state: 210, how: "change" },
        { state: 1001, how: "helper" },
        { state: 810, how: "hit" },
        { state: 1510, how: "counter" },
        { state: 90000, how: "helper" },
      ],
      untold: [],
    });
  });

  it("reads both answers of an ifelse, and keeps as written what it cannot tell", () => {
    const paths = pathsOf([
      controller("ChangeState", [[1, "Time = 9"]], {
        value: "ifelse(var(1), 210, 220)",
      }),
      controller("Helper", [[1, "Time = 0"]], { stateno: "1000+var(2)" }),
    ]);

    expect(paths).toEqual({
      states: [
        { state: 210, how: "change" },
        { state: 220, how: "change" },
      ],
      untold: ["1000+var(2)"],
    });
  });

  it("reads a number that a condition adds to: both answers", () => {
    const paths = pathsOf([
      controller("ChangeState", [[1, "Time = 9"]], {
        value: "210 + (Abs(P2BodyDist X) <= 20) * 5",
      }),
      controller("Helper", [[1, "Time = 0"]], {
        stateno: "1001+(var(13)=3)",
      }),
      controller("ChangeState", [[1, "Time = 9"]], {
        value: "300 + (var(1)=1) + (var(1)=2) * 10 + (var(1)=3) * 20",
      }),
    ]);

    expect(paths.states.map((path) => path.state)).toEqual([
      210, 215, 1001, 1002,
    ]);
    // More than four answers is a sum to be told as written.
    expect(paths.untold).toEqual([
      "300 + (var(1)=1) + (var(1)=2) * 10 + (var(1)=3) * 20",
    ]);
  });

  it("leaves out the common states, itself, and a way that is never taken", () => {
    const paths = pathsOf([
      LEAVES,
      controller("ChangeState", [[1, "Time = 9"]], { value: "200" }),
      controller("ChangeState", [[1, "0"]], { value: "240" }),
      controller("ChangeState", [[1, "Time = 2"]], { value: "5120" }),
      controller("HitDef", [[1, "Time = 0"]], { p1stateno: "-1" }),
    ]);

    expect(paths.states).toEqual([]);
  });
});
