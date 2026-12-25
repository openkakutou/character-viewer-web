import { describe, expect, it } from "vitest";
import type { Controller, StateDef } from "../wasm/types.ts";
import {
  ownSoundsPlayed,
  parsePlaySndValue,
  soundKey,
  soundReferences,
} from "./sound-references.ts";

function state(number: number, controllers: Controller[]): StateDef {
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
    controllers,
  };
}

function playSnd(value: string, type = "PlaySnd"): Controller {
  return { type, triggers: [], parameters: { value } };
}

describe("parsePlaySndValue", () => {
  it("reads a group and a sample as the character's own sound", () => {
    expect(parsePlaySndValue("5, 0")).toEqual({
      group: 5,
      sample: 0,
      source: "own",
    });
    expect(parsePlaySndValue("  7000 ,46 ")).toEqual({
      group: 7000,
      sample: 46,
      source: "own",
    });
  });

  it("takes the S prefix for the character's own sound, whatever its case", () => {
    expect(parsePlaySndValue("S5,0")?.source).toBe("own");
    expect(parsePlaySndValue("s7000,46")).toEqual({
      group: 7000,
      sample: 46,
      source: "own",
    });
  });

  it("takes the F prefix for a common sound, which the character's .snd does not hold", () => {
    expect(parsePlaySndValue("F5, 0")).toEqual({
      group: 5,
      sample: 0,
      source: "common",
    });
    expect(parsePlaySndValue("f 5,0")?.source).toBe("common");
  });

  it("takes any other prefix as not the character's own", () => {
    expect(parsePlaySndValue("M3,1")?.source).toBe("common");
  });

  it("leaves out a value that is not two numbers, which the data cannot say", () => {
    expect(parsePlaySndValue("var(1), 0")).toBeNull();
    expect(parsePlaySndValue("ifelse(a, 5, 6), 0")).toBeNull();
    expect(parsePlaySndValue("5")).toBeNull();
    expect(parsePlaySndValue("")).toBeNull();
  });
});

describe("soundReferences", () => {
  it("lists, by state, the sounds a state plays, and by sound the states that play it", () => {
    const references = soundReferences([
      state(200, [playSnd("5, 0"), playSnd("F1, 2")]),
      state(210, [playSnd("5, 0"), playSnd("5, 1")]),
    ]);
    expect(references.byState.get(200)).toEqual([
      { group: 5, sample: 0, source: "own" },
      { group: 1, sample: 2, source: "common" },
    ]);
    expect(references.playedBy.get(soundKey(5, 0))).toEqual([200, 210]);
    expect(references.playedBy.get(soundKey(5, 1))).toEqual([210]);
  });

  it("does not credit a state with a common sound as playing a sound of the character", () => {
    const references = soundReferences([state(200, [playSnd("F5, 0")])]);
    expect(references.playedBy.size).toBe(0);
  });

  it("lists a state once for a sound it plays twice, and each sound once for a state", () => {
    const references = soundReferences([
      state(200, [playSnd("5,0"), playSnd("5, 0")]),
    ]);
    expect(references.playedBy.get(soundKey(5, 0))).toEqual([200]);
    expect(references.byState.get(200)).toEqual([
      { group: 5, sample: 0, source: "own" },
    ]);
  });

  it("reads the type of a controller in any case, and ignores the others", () => {
    const references = soundReferences([
      state(1, [playSnd("5,0", "playsnd"), playSnd("5,1", "VarSet")]),
    ]);
    expect(references.playedBy.get(soundKey(5, 0))).toEqual([1]);
    expect(references.playedBy.has(soundKey(5, 1))).toBe(false);
  });

  it("has no entry for a state that plays nothing it can name", () => {
    const references = soundReferences([state(1, [playSnd("var(1), 0")])]);
    expect(references.byState.has(1)).toBe(false);
  });

  it("lists the states of a sound in number order", () => {
    const references = soundReferences([
      state(400, [playSnd("5,0")]),
      state(-2, [playSnd("5,0")]),
      state(100, [playSnd("5,0")]),
    ]);
    expect(references.playedBy.get(soundKey(5, 0))).toEqual([-2, 100, 400]);
  });
});

describe("ownSoundsPlayed", () => {
  function hitDef(parameters: Record<string, string>): Controller {
    return { type: "HitDef", triggers: [], parameters };
  }

  it("lists the sounds of the character's own .snd that a state plays, by PlaySnd, hitsound and guardsound", () => {
    const played = ownSoundsPlayed([
      state(200, [
        playSnd("5, 0"),
        hitDef({ hitsound: "S6, 1", guardsound: "s7,2" }),
      ]),
    ]);
    expect(played).toEqual([
      { state: 200, group: 5, sample: 0, via: "PlaySnd" },
      { state: 200, group: 6, sample: 1, via: "hitsound" },
      { state: 200, group: 7, sample: 2, via: "guardsound" },
    ]);
  });

  it("leaves out the engine's own sounds (F prefix, and a HitDef sound with no prefix), a negative group, expressions and anything that is not two numbers", () => {
    const played = ownSoundsPlayed([
      state(200, [
        playSnd("F5, 0"),
        // A negative group plays nothing (char.go playSound, ref 54d4148a).
        playSnd("-1, 0"),
        hitDef({ hitsound: "S-1, 0" }),
        playSnd("ifelse(var(1), 5, 6), 0"),
        hitDef({ hitsound: "F5, 3", guardsound: "-1" }),
        // Without a prefix a HitDef sound is the engine's (compiler_functions.go l.1863, ffxDefault).
        hitDef({ hitsound: "5, 0", guardsound: "6,0" }),
        hitDef({ hitsound: "ifelse(a, 1, 2), 0" }),
        hitDef({ damage: "10" }),
      ]),
    ]);
    expect(played).toEqual([]);
  });
});
