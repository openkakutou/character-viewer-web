import { describe, expect, it } from "vitest";
import type { Controller, StateDef } from "../wasm/types.ts";
import type { CommandFile } from "../wasm/types.ts";
import { type Move, buildMoves, matchesMove } from "./command-moves.ts";

function file(overrides: Partial<CommandFile> = {}): CommandFile {
  return {
    remap: {},
    defaults: { time: 15, bufferTime: 1 },
    commands: [],
    states: [],
    ...overrides,
  };
}

function command(
  name: string,
  input: string,
  time = 0,
  bufferTime = 0,
): CommandFile["commands"][number] {
  return { name, input, time, bufferTime };
}

function changeState(value: string, triggers: string[]): Controller {
  return {
    type: "ChangeState",
    triggers,
    parameters: { value },
  };
}

function stateMinus1(controllers: Controller[]): StateDef {
  return {
    number: -1,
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

describe("buildMoves", () => {
  it("makes one move of the commands that share a name, with each of their inputs, in file order", () => {
    const moves = buildMoves(
      file({
        commands: [
          command("TripleKFPalm", "~D, DF, F, D, DF, F, x", 20),
          command("QCF_x", "~D, DF, F, x"),
          command("TripleKFPalm", "~D, DF, F, D, DF, F, y", 20),
        ],
      }),
      [],
    );
    expect(moves.map((move) => move.name)).toEqual(["TripleKFPalm", "QCF_x"]);
    expect(moves[0]?.inputs.map((input) => input.raw)).toEqual([
      "~D, DF, F, D, DF, F, x",
      "~D, DF, F, D, DF, F, y",
    ]);
  });

  it("takes the time and the buffer of a command, else the file's defaults, else Ikemen GO's own 15 and 1", () => {
    const moves = buildMoves(
      file({
        defaults: { time: 18, bufferTime: 3 },
        commands: [command("own", "a", 20, 5), command("plain", "b")],
      }),
      [],
    );
    expect(moves[0]?.inputs[0]).toMatchObject({ time: 20, bufferTime: 5 });
    expect(moves[1]?.inputs[0]).toMatchObject({ time: 18, bufferTime: 3 });

    const bare = buildMoves(
      file({
        defaults: { time: 0, bufferTime: 0 },
        commands: [command("plain", "b")],
      }),
      [],
    );
    expect(bare[0]?.inputs[0]).toMatchObject({ time: 15, bufferTime: 1 });
  });

  it("sets apart the commands every character carries (holds, recovery, double taps) from the moves", () => {
    const moves = buildMoves(
      file({
        commands: [
          command("QCF_x", "~D, DF, F, x"),
          command("holdfwd", "/$F"),
          command("recovery", "x+y"),
          command("FF", "F, F"),
          command("BB", "B, B"),
          command("holdup", "/$U"),
          command("hold_x", "/x"),
        ],
      }),
      [],
    );
    const kinds = Object.fromEntries(moves.map((m) => [m.name, m.kind]));
    expect(kinds).toEqual({
      QCF_x: "move",
      holdfwd: "internal",
      recovery: "internal",
      FF: "internal",
      BB: "internal",
      holdup: "internal",
      hold_x: "internal",
    });
  });

  it("sets apart a command nobody can input: the engine or the computer raises it", () => {
    const moves = buildMoves(
      file({
        commands: [
          command("amadrop", ""),
          command("cpu_jump", "a"),
          command("AI_dash", "F, F"),
          command("x", "x"),
        ],
      }),
      [],
    );
    const kinds = Object.fromEntries(moves.map((m) => [m.name, m.kind]));
    expect(kinds).toEqual({
      amadrop: "computer",
      cpu_jump: "computer",
      AI_dash: "computer",
      x: "move",
    });
  });

  it("names the state a ChangeState of the command file leads to", () => {
    const moves = buildMoves(
      file({
        commands: [command("TripleKFPalm", "~D, DF, F, x")],
        states: [
          stateMinus1([
            changeState("3000", [
              'command = "TripleKFPalm"',
              "power >= 1000",
              "statetype = S",
            ]),
          ]),
        ],
      }),
      [],
    );
    expect(moves[0]?.states).toEqual([3000]);
  });

  it("also reads the states -1 of the character's own states, and joins both", () => {
    const moves = buildMoves(
      file({
        commands: [command("x", "x")],
        states: [stateMinus1([changeState("200", ['command = "x"'])])],
      }),
      [stateMinus1([changeState("210", ['command = "x"'])])],
    );
    expect(moves[0]?.states).toEqual([200, 210]);
  });

  it("reads the command name whatever its case and in an or of several, not a negation", () => {
    const moves = buildMoves(
      file({
        commands: [command("a", "a"), command("b", "b"), command("c", "c")],
        states: [
          stateMinus1([
            changeState("100", ['command = "A" || command = "b"']),
            changeState("101", ['command != "c"']),
          ]),
        ],
      }),
      [],
    );
    const byName = Object.fromEntries(moves.map((m) => [m.name, m.states]));
    expect(byName).toEqual({ a: [100], b: [100], c: [] });
  });

  it("leaves out a state that cannot be told from its expression, and a controller that is not ChangeState", () => {
    const moves = buildMoves(
      file({
        commands: [command("x", "x")],
        states: [
          stateMinus1([
            changeState("200 + var(1)", ['command = "x"']),
            {
              type: "VarSet",
              triggers: ['command = "x"'],
              parameters: { value: "5" },
            },
          ]),
        ],
      }),
      [],
    );
    expect(moves[0]?.states).toEqual([]);
  });

  it("lists a state once, sorted, even when several controllers lead to it", () => {
    const moves = buildMoves(
      file({
        commands: [command("x", "x")],
        states: [
          stateMinus1([
            changeState("400", ['command = "x"']),
            changeState("200", ['command = "x"']),
            changeState("400", ['command = "x"']),
          ]),
        ],
      }),
      [],
    );
    expect(moves[0]?.states).toEqual([200, 400]);
  });

  it("finds a ChangeState by its type in any case", () => {
    const moves = buildMoves(
      file({
        commands: [command("x", "x")],
        states: [
          stateMinus1([
            { ...changeState("200", ['command = "x"']), type: "changestate" },
          ]),
        ],
      }),
      [],
    );
    expect(moves[0]?.states).toEqual([200]);
  });

  it("puts the states reached by way of a variable after those reached straight, and keeps how", () => {
    const sets: Controller = {
      type: "VarSet",
      triggers: ['command = "qcf"'],
      parameters: { "var(40)": "9" },
    };
    const [move] = buildMoves(
      file({
        commands: [command("QCF", "~D, DF, F")],
        states: [
          stateMinus1([
            sets,
            changeState("900", ["var(40)", "ctrl"]),
            changeState("1000", ['command = "QCF"']),
          ]),
        ],
      }),
      [],
    );
    expect(move?.states).toEqual([1000, 900]);
    expect(move?.use?.routes.map((route) => route.through?.variable)).toEqual([
      undefined,
      "var(40)",
    ]);
  });

  it("keeps apart a way read inside a state, and has no use for a command no state reads", () => {
    const moves = buildMoves(
      file({ commands: [command("x", "x"), command("y", "y")] }),
      [
        {
          ...stateMinus1([changeState("210", ['command = "x"'])]),
          number: 200,
        },
      ],
    );
    expect(moves[0]?.states).toEqual([]);
    expect(moves[0]?.use?.routes).toMatchObject([{ state: 210, from: 200 }]);
    expect(moves[1]?.use).toBeNull();
  });

  it("is empty for a character with no commands", () => {
    expect(buildMoves(file(), [])).toEqual([]);
  });
});

describe("matchesMove", () => {
  const moves = buildMoves(
    file({
      commands: [
        command("QCF_x", "~D, DF, F, x"),
        command("Fireball", "~D, DF, F, y"),
        command("DP_x", "F, D, DF, x"),
        command("Hold", "/x"),
      ],
      states: [
        stateMinus1([
          changeState("1000", ['command = "QCF_x"']),
          changeState("1100", ['command = "DP_x"']),
        ]),
      ],
    }),
    [],
  );
  function get(name: string): Move {
    const move = moves.find((m) => m.name === name);
    if (move === undefined) throw new Error(`no move ${name}`);
    return move;
  }

  it("finds a move by the start of a word of its name, whatever the case", () => {
    expect(matchesMove(get("Fireball"), "fire")).toBe(true);
    expect(matchesMove(get("QCF_x"), "qcf")).toBe(true);
    expect(matchesMove(get("DP_x"), "qcf")).toBe(false);
  });

  it("finds a move by the usual name of its motion even when the name says nothing", () => {
    expect(matchesMove(get("Fireball"), "QCF")).toBe(true);
    expect(matchesMove(get("DP_x"), "dp")).toBe(true);
    expect(matchesMove(get("DP_x"), "qcf")).toBe(false);
  });

  it("finds a move by its directions in numpad digits", () => {
    expect(matchesMove(get("Fireball"), "236")).toBe(true);
    expect(matchesMove(get("DP_x"), "623")).toBe(true);
    expect(matchesMove(get("DP_x"), "236")).toBe(false);
  });

  it("finds a move by the state it leads to, with or without the word state", () => {
    expect(matchesMove(get("QCF_x"), "1000")).toBe(true);
    expect(matchesMove(get("QCF_x"), "state 1000")).toBe(true);
    expect(matchesMove(get("DP_x"), "state 1000")).toBe(false);
  });

  it("asks for every word typed", () => {
    expect(matchesMove(get("Fireball"), "fire 236")).toBe(true);
    expect(matchesMove(get("Fireball"), "fire 623")).toBe(false);
  });

  it("matches everything for an empty query", () => {
    expect(matchesMove(get("Hold"), "  ")).toBe(true);
  });
});
