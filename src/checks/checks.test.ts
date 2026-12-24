import { describe, expect, it } from "vitest";
import type { CharacterData, Frame, StateDef } from "../wasm/types.ts";
import { REQUIRED_ANIMATIONS, checkCharacter, isNote } from "./checks.ts";

function frame(group: number, image: number): Frame {
  return {
    group,
    image,
    x: 0,
    y: 0,
    time: 5,
    flip: "",
    blend: "",
    clsn1: [],
    clsn2: [],
  };
}

function state(
  number: number,
  anim: number,
  controllers: StateDef["controllers"] = [],
): StateDef {
  return { number, anim, headerExprs: {}, controllers } as unknown as StateDef;
}

function sheet(...keys: [number, number][]): CharacterData["sprites"] {
  const groups = new Map<number, CharacterData["sprites"][number]["sprites"]>();
  for (const [group, image] of keys) {
    const sprites = groups.get(group) ?? [];
    sprites.push({
      group,
      image,
      width: 1,
      height: 1,
      axisX: 0,
      axisY: 0,
      palette: 0,
    });
    groups.set(group, sprites);
  }
  return [...groups].map(([index, sprites]) => ({ index, sprites }));
}

/** A character that lacks nothing the checks look for. */
function complete(): CharacterData {
  return {
    animations: REQUIRED_ANIMATIONS.map((number) => ({
      number,
      frames: [frame(0, 0)],
      loopStart: 0,
    })),
    sprites: sheet([0, 0], [9000, 0], [9000, 1]),
    stateDefs: [state(200, 0)],
    stateFileReports: [],
  } as unknown as CharacterData;
}

describe("checkCharacter", () => {
  it("finds nothing to say of a character that lacks nothing", () => {
    expect(checkCharacter(complete()).findings).toEqual([]);
  });

  it("names a required animation the .air lacks, with the states that play it", () => {
    const character = complete();
    character.animations = character.animations.filter(
      (a) => a.number !== 5000,
    );
    character.stateDefs = [state(200, 0), state(5000, 5000)];
    const found = checkCharacter(character).findings;
    expect(found).toContainEqual({
      kind: "missing-animation",
      number: 5000,
      playedBy: [5000],
    });
  });

  it("names a state that plays an animation the .air does not define, but not one with no animation (-1)", () => {
    const character = complete();
    character.stateDefs = [state(200, 777), state(210, -1), state(220, 11)];
    const found = checkCharacter(character).findings;
    expect(found).toContainEqual({
      kind: "state-without-animation",
      state: 200,
      animation: 777,
    });
    expect(
      found.filter((f) => f.kind === "state-without-animation"),
    ).toHaveLength(1);
  });

  it("names the portraits the sheet lacks, only when the character has a sheet", () => {
    const character = complete();
    character.sprites = sheet([0, 0]);
    const found = checkCharacter(character).findings;
    expect(found).toContainEqual({
      kind: "missing-sprite",
      group: 9000,
      image: 0,
    });
    expect(found).toContainEqual({
      kind: "missing-sprite",
      group: 9000,
      image: 1,
    });
    character.sprites = [];
    expect(
      checkCharacter(character).findings.filter(
        (f) => f.kind === "missing-sprite",
      ),
    ).toEqual([]);
  });

  it("gathers the frames of an animation that name sprites the sheet lacks, once each", () => {
    const character = complete();
    character.animations.push({
      number: 300,
      frames: [frame(300, 1), frame(300, 1), frame(300, 2), frame(0, 0)],
      loopStart: 0,
    });
    const found = checkCharacter(character).findings;
    expect(found).toContainEqual({
      kind: "frames-without-sprite",
      animation: 300,
      sprites: [
        [300, 1],
        [300, 2],
      ],
    });
  });

  it("notes the sprites no animation uses, leaving the portraits and group 0 alone", () => {
    const character = complete();
    character.sprites = sheet([0, 0], [0, 1], [9000, 0], [9000, 1], [200, 3]);
    const found = checkCharacter(character).findings;
    expect(found.filter((f) => f.kind === "unused-sprite")).toEqual([
      { kind: "unused-sprite", group: 200, image: 3 },
    ]);
    expect(isNote(found.find((f) => f.kind === "unused-sprite") as never)).toBe(
      true,
    );
  });

  it("names a ChangeState to a state no file defines, and not the engine's common states while stcommon is not read", () => {
    const character = complete();
    character.stateDefs = [
      state(200, 0, [
        { type: "ChangeState", triggers: ["1"], parameters: { value: "3109" } },
        { type: "ChangeState", triggers: ["1"], parameters: { value: "0" } },
        { type: "ChangeState", triggers: ["1"], parameters: { value: "5000" } },
        {
          type: "ChangeState",
          triggers: ["1"],
          parameters: { value: "var(1)" },
        },
      ]),
    ];
    const found = checkCharacter(character).findings.filter(
      (f) => f.kind === "missing-state",
    );
    expect(found).toEqual([
      { kind: "missing-state", state: 3109, from: [200] },
    ]);
  });

  it("holds the engine's common states to what the character reads once stcommon is read", () => {
    const character = complete();
    character.stateFileReports = [
      {
        key: "stcommon",
        path: "common1.cns",
        status: "read",
        file: "common1.cns",
      },
    ] as never;
    character.stateDefs = [
      state(200, 0, [
        { type: "ChangeState", triggers: ["1"], parameters: { value: "0" } },
      ]),
    ];
    expect(checkCharacter(character).findings).toContainEqual({
      kind: "missing-state",
      state: 0,
      from: [200],
    });
  });
});
