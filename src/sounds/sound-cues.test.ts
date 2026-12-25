import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Controller, StateDef } from "../wasm/types.ts";
import { createCuePlayer, planSoundCues } from "./sound-cues.ts";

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

/** A `.cns` PlaySnd: its trigger groups, and every line of them in `triggers`. */
function cns(
  value: string,
  groups: string[][],
  all: string[] = [],
): Controller {
  return {
    type: "PlaySnd",
    triggers: [...all, ...groups.flat()],
    triggerNumbers: [
      ...all.map(() => 0),
      ...groups.flatMap((group, index) => group.map(() => index + 1)),
    ],
    parameters: { value },
  };
}

/** A `.zss` PlaySnd: the conditions of the blocks around it. */
function zss(value: string, conditions: string[]): Controller {
  return { type: "PlaySnd", triggers: conditions, parameters: { value } };
}

describe("planSoundCues", () => {
  it("takes a sound at a plain time or frame of the state as a cue", () => {
    const plan = planSoundCues([
      state(200, [
        cns("5, 0", [["Time = 3"]]),
        cns("5, 1", [["AnimElem = 2"]]),
        cns("5, 2", [["time=0"]]),
      ]),
    ]);
    expect(plan.cues).toEqual([
      { kind: "time", at: 3, group: 5, sample: 0 },
      { kind: "frame", at: 2, group: 5, sample: 1 },
      { kind: "time", at: 0, group: 5, sample: 2 },
    ]);
    expect(plan.undecided).toBe(0);
  });

  it("takes each group of triggers that is plain as one cue", () => {
    const plan = planSoundCues([
      state(200, [cns("5, 0", [["AnimElem = 2"], ["AnimElem = 5"]])]),
    ]);
    expect(plan.cues.map((cue) => [cue.kind, cue.at])).toEqual([
      ["frame", 2],
      ["frame", 5],
    ]);
  });

  it("leaves out, and counts, a sound that depends on anything more than the time or the frame", () => {
    const plan = planSoundCues([
      state(200, [
        cns("5, 0", [["AnimElem = 2", "MoveContact"]]),
        cns("5, 1", [["Time = 3"]], ["Life > 0"]),
        cns("5, 2", [["Time >= 3"]]),
        cns("5, 3", [["Time = 3"], ["MoveHit"]]),
      ]),
    ]);
    expect(plan.cues).toEqual([]);
    expect(plan.undecided).toBe(4);
  });

  it("counts a sound named by an expression, which no one can tell", () => {
    const plan = planSoundCues([
      state(200, [
        cns("var(1), 0", [["Time = 3"]]),
        cns("ifelse(a, 1, 2), 5", [["Time = 3"]]),
      ]),
    ]);
    expect(plan.cues).toEqual([]);
    expect(plan.undecided).toBe(2);
  });

  it("does not play the engine's common sounds, which are not in the character's .snd, and does not count them", () => {
    const plan = planSoundCues([state(200, [cns("F5, 0", [["Time = 3"]])])]);
    expect(plan.cues).toEqual([]);
    expect(plan.undecided).toBe(0);
  });

  it("reads a .zss controller by the conditions around it", () => {
    const plan = planSoundCues([
      state(200, [
        zss("s7000, 46", ["AnimElem = 5"]),
        zss("5, 0", ["AnimElem = 5", "MoveHit"]),
        zss("5, 1", []),
      ]),
    ]);
    expect(plan.cues).toEqual([
      { kind: "frame", at: 5, group: 7000, sample: 46 },
    ]);
    expect(plan.undecided).toBe(2);
  });

  it("ignores controllers that are not PlaySnd, and joins the states given", () => {
    const plan = planSoundCues([
      state(200, [
        { type: "VarSet", triggers: [], parameters: {} },
        cns("1, 1", [["Time = 1"]]),
      ]),
      state(210, [cns("2, 2", [["Time = 2"]])]),
    ]);
    expect(plan.cues.map((cue) => [cue.group, cue.sample])).toEqual([
      [1, 1],
      [2, 2],
    ]);
  });
});

describe("createCuePlayer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const plan = {
    cues: [
      { kind: "time" as const, at: 3, group: 5, sample: 0 },
      { kind: "frame" as const, at: 2, group: 5, sample: 1 },
    ],
    undecided: 0,
  };

  it("plays a frame cue when its frame is shown", () => {
    const play = vi.fn();
    const player = createCuePlayer({ play }, 1000 / 60);
    player.setPlan(plan);
    player.setEnabled(true);
    player.frameShown(0);
    expect(play).not.toHaveBeenCalled();
    player.frameShown(1);
    expect(play).toHaveBeenCalledWith(5, 1);
  });

  it("plays a time cue at its tick from the start of the playback", () => {
    const play = vi.fn();
    const player = createCuePlayer({ play }, 1000 / 60);
    player.setPlan(plan);
    player.setEnabled(true);
    player.start(0);
    vi.advanceTimersByTime(40);
    expect(play).not.toHaveBeenCalled();
    vi.advanceTimersByTime(20);
    expect(play).toHaveBeenCalledWith(5, 0);
  });

  it("counts the ticks already played when a playback goes on from the middle", () => {
    const play = vi.fn();
    const player = createCuePlayer({ play }, 1000 / 60);
    player.setPlan(plan);
    player.setEnabled(true);
    player.start(2);
    vi.advanceTimersByTime(20);
    expect(play).toHaveBeenCalledWith(5, 0);
  });

  it("plays nothing for a time that is already past when the playback goes on", () => {
    const play = vi.fn();
    const player = createCuePlayer({ play }, 1000 / 60);
    player.setPlan(plan);
    player.setEnabled(true);
    player.start(10);
    vi.advanceTimersByTime(1000);
    expect(play).not.toHaveBeenCalled();
  });

  it("plays nothing while it is off, and nothing more once stopped", () => {
    const play = vi.fn();
    const player = createCuePlayer({ play }, 1000 / 60);
    player.setPlan(plan);
    player.start(0);
    player.frameShown(1);
    vi.advanceTimersByTime(1000);
    expect(play).not.toHaveBeenCalled();

    player.setEnabled(true);
    player.start(0);
    player.stop();
    vi.advanceTimersByTime(1000);
    expect(play).not.toHaveBeenCalled();
  });

  it("forgets the cues of the animation before when it is given a new plan", () => {
    const play = vi.fn();
    const player = createCuePlayer({ play }, 1000 / 60);
    player.setPlan(plan);
    player.setEnabled(true);
    player.start(0);
    player.setPlan({ cues: [], undecided: 0 });
    vi.advanceTimersByTime(1000);
    expect(play).not.toHaveBeenCalled();
  });
});
