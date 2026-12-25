import { describe, expect, it } from "vitest";
import type { SoundListing } from "../sounds/snd-file.ts";
import type { CharacterData, Frame, StateDef } from "../wasm/types.ts";
import {
  REQUIRED_ANIMATIONS,
  checkCharacter,
  checkSounds,
  isNote,
} from "./checks.ts";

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
      animation: 777,
      states: [200],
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
      kind: "missing-sprites",
      group: 9000,
      images: [0, 1],
      animations: [],
      selectScreen: true,
    });
    character.sprites = [];
    expect(
      checkCharacter(character).findings.filter(
        (f) => f.kind === "missing-sprites",
      ),
    ).toEqual([]);
  });

  it("groups by cause: one line for a sprite group with missing images, with every animation that names them", () => {
    const character = complete();
    character.animations.push(
      {
        number: 300,
        frames: [frame(300, 1), frame(300, 1), frame(300, 2), frame(0, 0)],
        loopStart: 0,
      },
      { number: 310, frames: [frame(300, 1), frame(400, 0)], loopStart: 0 },
    );
    const found = checkCharacter(character).findings.filter(
      (f) => f.kind === "missing-sprites",
    );
    expect(found).toEqual([
      {
        kind: "missing-sprites",
        group: 300,
        images: [1, 2],
        animations: [300, 310],
        selectScreen: false,
      },
      {
        kind: "missing-sprites",
        group: 400,
        images: [0],
        animations: [310],
        selectScreen: false,
      },
    ]);
  });

  it("puts the group that lacks most images first", () => {
    const character = complete();
    character.animations.push(
      { number: 300, frames: [frame(300, 2)], loopStart: 0 },
      {
        number: 310,
        frames: [frame(400, 1), frame(400, 2), frame(400, 3)],
        loopStart: 0,
      },
    );
    const found = checkCharacter(character).findings.filter(
      (f) => f.kind === "missing-sprites",
    );
    expect(
      found.map((f) => (f.kind === "missing-sprites" ? f.group : 0)),
    ).toEqual([400, 300]);
  });

  it("groups the states that play the same missing animation in one line", () => {
    const character = complete();
    character.stateDefs = [state(200, 777), state(210, 777), state(220, 778)];
    const found = checkCharacter(character).findings.filter(
      (f) => f.kind === "state-without-animation",
    );
    expect(found).toEqual([
      { kind: "state-without-animation", animation: 777, states: [200, 210] },
      { kind: "state-without-animation", animation: 778, states: [220] },
    ]);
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

describe("checkSounds", () => {
  const play = (value: string) => ({
    type: "PlaySnd",
    triggers: [],
    parameters: { value },
  });
  const hit = (parameters: Record<string, string>) => ({
    type: "HitDef",
    triggers: [],
    parameters,
  });
  function listed(entries: Record<string, string | null>): SoundListing {
    return { status: "listed", reasons: new Map(Object.entries(entries)) };
  }

  it("finds nothing when every sound a state plays is in the .snd and decodes", () => {
    const states = [state(200, 0, [play("0, 0"), hit({ hitsound: "S5, 1" })])];
    expect(checkSounds(states, listed({ "0,0": null, "5,1": null }))).toEqual(
      [],
    );
  });

  it("groups the sounds the .snd lacks by sound group, with the states that play them", () => {
    const states = [
      state(200, 0, [play("5, 0"), play("5, 2")]),
      state(210, 0, [play("5, 2"), play("6, 0")]),
    ];
    const found = checkSounds(states, listed({ "6,0": null }));
    expect(found).toEqual([
      {
        kind: "missing-sounds",
        group: 5,
        samples: [0, 2],
        states: [200, 210],
        plays: [
          { state: 200, group: 5, sample: 0, via: "PlaySnd" },
          { state: 200, group: 5, sample: 2, via: "PlaySnd" },
          { state: 210, group: 5, sample: 2, via: "PlaySnd" },
        ],
      },
    ]);
  });

  it("groups the sounds that cannot be decoded by the reason, with the states that play them", () => {
    const states = [
      state(700, 0, [play("0, 0")]),
      state(710, 0, [play("0, 1")]),
    ];
    const found = checkSounds(
      states,
      listed({ "0,0": "missing data chunk", "0,1": "missing data chunk" }),
    );
    expect(found).toEqual([
      {
        kind: "undecodable-sounds",
        reason: "missing data chunk",
        sounds: [
          [0, 0],
          [0, 1],
        ],
        states: [700, 710],
        plays: [
          { state: 700, group: 0, sample: 0, via: "PlaySnd" },
          { state: 710, group: 0, sample: 1, via: "PlaySnd" },
        ],
      },
    ]);
  });

  it("says nothing of the engine's common sounds, of an expression, or of a negative group", () => {
    const states = [
      state(200, 0, [
        play("F5, 0"),
        play("ifelse(a, 1, 2), 0"),
        play("-1, 0"),
        hit({ hitsound: "5, 0", guardsound: "F6, 0" }),
      ]),
    ];
    expect(checkSounds(states, listed({}))).toEqual([]);
  });

  it("says nothing when there is no .snd to look in: the Sounds section says why", () => {
    const states = [state(200, 0, [play("5, 0")])];
    expect(checkSounds(states, { status: "unavailable" })).toEqual([]);
  });
});
