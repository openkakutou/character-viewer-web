import { describe, expect, it } from "vitest";
import type { StateAttack } from "../character-text/state-attacks.ts";
import type { Animation, Frame } from "../wasm/types.ts";
import {
  attackText,
  moveDataText,
  moveTiming,
  neverText,
} from "./move-data.ts";

function frame(time: number, attack = false): Frame {
  return {
    group: 0,
    image: 0,
    x: 0,
    y: 0,
    time,
    flip: "",
    blend: "",
    clsn1: attack ? [{ left: 5, top: -50, right: 40, bottom: -40 }] : [],
    clsn2: [],
  };
}

function animation(frames: Frame[]): Animation {
  return { number: 200, frames, loopStart: 0 };
}

describe("moveTiming", () => {
  it("reads startup, active and recovery in ticks from the frames that carry an attack box", () => {
    const timing = moveTiming(
      animation([frame(2), frame(4), frame(3, true), frame(2, true), frame(9)]),
    );
    expect(timing).toEqual({
      startup: 6,
      active: [{ ticks: 5, gapAfter: null }],
      recovery: 9,
      total: 20,
    });
  });

  it("keeps the parts with an attack box apart, with the ticks between them, and the same total", () => {
    const timing = moveTiming(
      animation([frame(1), frame(2, true), frame(3), frame(2, true), frame(1)]),
    );
    expect(timing).toEqual({
      startup: 1,
      active: [
        { ticks: 2, gapAfter: 3 },
        { ticks: 2, gapAfter: null },
      ],
      recovery: 1,
      total: 9,
    });
  });

  it("makes one part of frames with a box that follow each other", () => {
    const timing = moveTiming(
      animation([frame(2, true), frame(3, true), frame(4)]),
    );
    expect(timing?.active).toEqual([{ ticks: 5, gapAfter: null }]);
  });

  it("holds a frame of unlimited time for one tick, as the players do", () => {
    const timing = moveTiming(animation([frame(2), frame(-1, true)]));
    expect(timing).toEqual({
      startup: 2,
      active: [{ ticks: 1, gapAfter: null }],
      recovery: 0,
      total: 3,
    });
  });

  it("is nothing for an animation with no attack box", () => {
    expect(moveTiming(animation([frame(5), frame(5)]))).toBeNull();
    expect(moveTiming(animation([]))).toBeNull();
  });
});

function attack(overrides: Partial<StateAttack> = {}): StateAttack {
  return {
    type: "HitDef",
    index: 0,
    hit: { text: "23", value: 23, reads: [] },
    guard: null,
    hitFlag: "MAF",
    guardFlag: "MA",
    when: [["AnimElem = 2"]],
    never: null,
    ...overrides,
  };
}

describe("attackText", () => {
  it("says the damage, on guard too when there is some, and what the attack hits", () => {
    const guard = { text: "4", value: 4, reads: [] };
    expect(attackText(attack({ guard }))).toBe(
      "Damage 23 (4 on guard) · Hits MAF · Guard MA",
    );
    const none = { text: "0", value: 0, reads: [] };
    expect(attackText(attack({ guard: none }))).toBe(
      "Damage 23 · Hits MAF · Guard MA",
    );
  });

  it("gives the value of an expression that can be computed, before it", () => {
    const hit = { text: "ceil(30*1.5)", value: 45, reads: [] };
    expect(attackText(attack({ hit }))).toBe(
      "Damage 45 = ceil(30*1.5) · Hits MAF · Guard MA",
    );
  });

  it("writes an expression that cannot, with what it depends on, each once and the rest counted", () => {
    const hit = { text: "30+var(1)", value: null, reads: ["var(1)"] };
    const guard = { text: "var(1)", value: null, reads: ["var(1)"] };
    expect(attackText(attack({ hit, guard }))).toBe(
      "Damage 30+var(1) (var(1) on guard) · Depends on var(1) · Hits MAF · Guard MA",
    );
    const many = ["a", "b", "c", "d", "e", "f"];
    expect(
      attackText(attack({ hit: { text: "x", value: null, reads: many } })),
    ).toContain("Depends on a; b; c; d and 2 more");
  });

  it("says no damage written is 0, and the flags the game takes when none is written", () => {
    expect(
      attackText(attack({ hit: null, hitFlag: null, guardFlag: null })),
    ).toBe(
      "Damage 0 (none written) · Hits MAF (default) · Guard none (default)",
    );
  });

  it("names a projectile, and says what a TargetLifeAdd takes", () => {
    expect(attackText(attack({ type: "Projectile" }))).toBe(
      "Projectile: Damage 23 · Hits MAF · Guard MA",
    );
    const life = (hit: StateAttack["hit"]) =>
      attackText(attack({ type: "TargetLifeAdd", hit }));
    expect(life({ text: "-80", value: -80, reads: [] })).toBe(
      "Takes 80 life from the opponent it holds (TargetLifeAdd)",
    );
    expect(life({ text: "-80*fvar(3)", value: null, reads: ["fvar(3)"] })).toBe(
      "Adds -80*fvar(3) to the life of the opponent it holds (TargetLifeAdd) · Depends on fvar(3)",
    );
  });
});

describe("neverText", () => {
  it("is nothing for an attack that may come", () => {
    expect(neverText(attack())).toBeNull();
  });

  it("gives each reason with the line and the fact it meets", () => {
    const text = neverText(
      attack({
        never: [
          {
            kind: "element",
            trigger: "AnimElem = 9",
            animation: 200,
            elements: 6,
          },
          { kind: "time", trigger: "Time = 50", animation: 200, ticks: 20 },
        ],
      }),
    );
    expect(text).toBe(
      "This hit never comes: it waits for “AnimElem = 9”, and animation 200 has 6 elements; it waits for “Time = 50”, and the state ends with animation 200, after 20 ticks.",
    );
  });

  it("says a missing attack box, from the start or from a line on, and a trigger never true", () => {
    const why = (never: StateAttack["never"]) => neverText(attack({ never }));
    expect(why([{ kind: "no-box", animation: 200, after: null }])).toBe(
      "This hit never comes: animation 200 has no attack box (Clsn1).",
    );
    expect(
      why([{ kind: "no-box", animation: 200, after: "AnimElem = 4" }]),
    ).toBe(
      "This hit never comes: it starts at “AnimElem = 4”, and animation 200 has no attack box (Clsn1) from there on.",
    );
    expect(why([{ kind: "false", trigger: "0" }])).toBe(
      "This hit never comes: “0” is never true.",
    );
  });
});

describe("moveDataText", () => {
  const timing = {
    startup: 6,
    active: [{ ticks: 5, gapAfter: null }],
    recovery: 9,
    total: 20,
  };

  it("is one line: the timing, then the attack", () => {
    expect(moveDataText(timing, [attack()])).toBe(
      "Startup 6 · Active 5 · Recovery 9 ticks (20 in all) — Damage 23 · Hits MAF · Guard MA",
    );
  });

  it("writes the parts of the attack with the gaps between them in brackets", () => {
    const text = moveDataText(
      {
        startup: 13,
        active: [
          { ticks: 3, gapAfter: 12 },
          { ticks: 3, gapAfter: 12 },
          { ticks: 3, gapAfter: null },
        ],
        recovery: 20,
        total: 66,
      },
      null,
    );
    expect(text).toBe(
      "Startup 13 · Active 3 (12) 3 (12) 3 · Recovery 20 ticks (66 in all)",
    );
  });

  it("counts the attacks when there are several", () => {
    expect(moveDataText(timing, [attack(), attack({ index: 1 })])).toBe(
      "Startup 6 · Active 5 · Recovery 9 ticks (20 in all) — 2 attacks",
    );
  });

  it("says which half it lacks, and nothing of a state that is not in the files", () => {
    const none = "no attack in this state (HitDef, Projectile, TargetLifeAdd)";
    expect(moveDataText(timing, [])).toBe(
      `Startup 6 · Active 5 · Recovery 9 ticks (20 in all) — ${none}`,
    );
    expect(moveDataText(null, [])).toBe(
      `No attack box in its animation — ${none}`,
    );
    expect(moveDataText(null, null)).toBeNull();
  });
});
