import { describe, expect, it } from "vitest";
import type { Animation, Controller, Frame, StateDef } from "../wasm/types.ts";
import { hitDefOf, moveDataText, moveTiming } from "./move-data.ts";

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

function controller(
  type: string,
  parameters: Record<string, string>,
): Controller {
  return { type, triggers: ["1"], parameters };
}

function state(controllers: Controller[]): StateDef {
  return { number: 200, controllers } as unknown as StateDef;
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

describe("hitDefOf", () => {
  it("reads damage, hit flags and guard flags as the HitDef writes them", () => {
    const hit = hitDefOf(
      state([
        controller("HitDef", {
          damage: "23, 4",
          hitflag: "MAF",
          guardflag: "MA",
        }),
      ]),
    );
    expect(hit).toEqual({
      damage: "23",
      guardDamage: "4",
      hitFlag: "MAF",
      guardFlag: "MA",
      more: 0,
    });
  });

  it("says an expression is one, and counts the other HitDefs of the state", () => {
    const hit = hitDefOf(
      state([
        controller("hitdef", {
          damage: "ifelse(var(1), 40, 30)",
          guardflag: "M",
        }),
        controller("HitDef", { damage: "10" }),
        controller("HitDef", { damage: "12" }),
      ]),
    );
    expect(hit).toMatchObject({
      damage: null,
      guardFlag: "M",
      hitFlag: null,
      more: 2,
    });
  });

  it("is nothing for a state with no HitDef", () => {
    expect(
      hitDefOf(state([controller("ChangeState", { value: "0" })])),
    ).toBeNull();
    expect(hitDefOf(undefined)).toBeNull();
  });
});

describe("moveDataText", () => {
  const timing = {
    startup: 6,
    active: [{ ticks: 5, gapAfter: null }],
    recovery: 9,
    total: 20,
  };

  it("is one line: the timing, then what the HitDef writes", () => {
    const text = moveDataText(timing, {
      damage: "23",
      guardDamage: null,
      hitFlag: "MAF",
      guardFlag: "MA",
      more: 0,
    });
    expect(text).toBe(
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
      "Startup 13 · Active 3 (12) 3 (12) 3 · Recovery 20 ticks (66 in all) — no HitDef in this state",
    );
  });

  it("says the value the game takes when the HitDef does not write the flags: hits MAF, no guard", () => {
    const text = moveDataText(timing, {
      damage: "10",
      guardDamage: null,
      hitFlag: null,
      guardFlag: null,
      more: 0,
    });
    expect(text).toBe(
      "Startup 6 · Active 5 · Recovery 9 ticks (20 in all) — Damage 10 · Hits MAF (default) · Guard none (default)",
    );
  });

  it("says what is not a number, instead of guessing", () => {
    const text = moveDataText(timing, {
      damage: null,
      guardDamage: null,
      hitFlag: null,
      guardFlag: null,
      more: 1,
    });
    expect(text).toBe(
      "Startup 6 · Active 5 · Recovery 9 ticks (20 in all) — Damage by an expression · Hits MAF (default) · Guard none (default) (and 1 more HitDef)",
    );
  });

  it("says which half it lacks", () => {
    expect(moveDataText(timing, null)).toBe(
      "Startup 6 · Active 5 · Recovery 9 ticks (20 in all) — no HitDef in this state",
    );
    expect(
      moveDataText(null, {
        damage: "5",
        guardDamage: null,
        hitFlag: "MA",
        guardFlag: "MA",
        more: 0,
      }),
    ).toBe("No attack box in its animation — Damage 5 · Hits MA · Guard MA");
    expect(moveDataText(null, null)).toBeNull();
    expect(moveDataText(null, null, true)).toBe(
      "No attack box in its animation — no HitDef in this state",
    );
  });
});
