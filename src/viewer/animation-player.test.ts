import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  resetPreferencesForTests,
  setBeginnerMode,
} from "../preferences/preferences.ts";
import type { SectionNavigation } from "../shell/navigation.ts";
import type { SpritePixelResult } from "../wasm/bridge.ts";
import type { Controller } from "../wasm/types.ts";
import type {
  Animation,
  CharacterData,
  ClsnBox,
  Frame,
} from "../wasm/types.ts";
import {
  MS_PER_TICK,
  clampLoopStart,
  computeClsnRect,
  computeNextFrameIndex,
  effectiveTickDuration,
  isBlankFrame,
  renderAnimationPlayer,
} from "./animation-player.ts";

function frame(overrides: Partial<Frame> = {}): Frame {
  return {
    group: 0,
    image: 0,
    x: 0,
    y: 0,
    time: 5,
    flip: "",
    blend: "",
    clsn1: [],
    clsn2: [],
    ...overrides,
  };
}

function characterWithAnimations(animations: Animation[]): CharacterData {
  return {
    name: "Test",
    animations,
    sprites: [
      {
        index: 0,
        sprites: [
          {
            group: 0,
            image: 0,
            width: 57,
            height: 103,
            axisX: 25,
            axisY: 99,
            palette: 0,
          },
          {
            group: 0,
            image: 1,
            width: 20,
            height: 20,
            axisX: 10,
            axisY: 10,
            palette: 0,
          },
        ],
      },
    ],
    stateDefs: [],
    palettes: [],
    author: "",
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
  };
}

const sffBytes = new Uint8Array([1, 2, 3]);

function okResult(width: number, height: number): SpritePixelResult {
  return {
    ok: true,
    pixels: new Uint8Array(width * height * 4),
    width,
    height,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("effectiveTickDuration", () => {
  it("returns the frame's own time when positive", () => {
    expect(effectiveTickDuration(frame({ time: 10 }))).toBe(10);
  });

  it("clamps a zero time to a minimum 1-tick hold", () => {
    expect(effectiveTickDuration(frame({ time: 0 }))).toBe(1);
  });

  it("clamps MUGEN's 'hold forever' negative time to a minimum 1-tick hold", () => {
    expect(effectiveTickDuration(frame({ time: -1 }))).toBe(1);
  });

  it("clamps any other negative time the same way", () => {
    expect(effectiveTickDuration(frame({ time: -100 }))).toBe(1);
  });
});

describe("isBlankFrame", () => {
  it("is true for the -1,-1 blank sentinel", () => {
    expect(isBlankFrame(frame({ group: -1, image: -1 }))).toBe(true);
  });

  it("is true for any negative group value, not just -1", () => {
    expect(isBlankFrame(frame({ group: -1, image: 0 }))).toBe(true);
  });

  it("is true for any negative image value, not just -1", () => {
    expect(isBlankFrame(frame({ group: 0, image: -2 }))).toBe(true);
  });

  it("is false for a real, non-negative sprite reference", () => {
    expect(isBlankFrame(frame({ group: 0, image: 1 }))).toBe(false);
  });
});

describe("clampLoopStart", () => {
  it("keeps an in-range loopStart unchanged", () => {
    expect(clampLoopStart(2, 5)).toBe(2);
  });

  it("clamps a negative loopStart to 0", () => {
    expect(clampLoopStart(-1, 5)).toBe(0);
  });

  it("clamps an out-of-range loopStart to 0", () => {
    expect(clampLoopStart(10, 5)).toBe(0);
  });

  it("never returns a non-finite index for an empty frame list", () => {
    expect(clampLoopStart(0, 0)).toBe(0);
  });
});

describe("computeNextFrameIndex", () => {
  it("advances to the next frame when not at the end", () => {
    expect(computeNextFrameIndex(0, 3, 0, false)).toBe(1);
  });

  it("stops (returns null) at the last frame when not looping", () => {
    expect(computeNextFrameIndex(2, 3, 0, false)).toBeNull();
  });

  it("wraps back to loopStart at the last frame when looping", () => {
    expect(computeNextFrameIndex(2, 3, 1, true)).toBe(1);
  });

  it("wraps a single-frame animation back to itself when looping", () => {
    expect(computeNextFrameIndex(0, 1, 0, true)).toBe(0);
  });

  it("stops on a single-frame animation when not looping", () => {
    expect(computeNextFrameIndex(0, 1, 0, false)).toBeNull();
  });
});

describe("computeClsnRect", () => {
  it("offsets the box by the sprite's axis point, same pixel space as the image", () => {
    const box: ClsnBox = { left: -5, top: -10, right: 5, bottom: 0 };
    const rect = computeClsnRect(box, 8, 12);
    expect(rect).toEqual({ x: 3, y: 2, width: 10, height: 10 });
  });

  it("produces a zero-size rect for a degenerate box without throwing", () => {
    const box: ClsnBox = { left: 0, top: 0, right: 0, bottom: 0 };
    const rect = computeClsnRect(box, 0, 0);
    expect(rect).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });
});

/**
 * A `<wuik-switch>` reports a user toggle through its own `wuik-change`
 * event (never for a programmatic change), so a test plays the part of the
 * switch's inner checkbox: it sets the state, then fires the same event.
 */
function toggleSwitch(
  root: HTMLElement,
  className: string,
  checked: boolean,
): void {
  const toggle = root.querySelector<HTMLElement & { checked?: boolean }>(
    `.${className}`,
  );
  if (!toggle) throw new Error(`${className} not found`);
  toggle.checked = checked;
  toggle.dispatchEvent(
    new CustomEvent("wuik-change", {
      detail: { checked, indeterminate: false },
      bubbles: true,
    }),
  );
}

/** Picks an animation the way a user does: a click on its row in the list. */
function selectAnimationNumber(root: HTMLElement, value: string): void {
  const row = root.querySelector<HTMLElement>(
    `.animation-list__row[data-number="${value}"]`,
  );
  if (!row) throw new Error(`row ${value} not found`);
  row.click();
}

describe("renderAnimationPlayer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders nothing when no character is loaded", () => {
    const root = document.createElement("div");
    renderAnimationPlayer(root, null, null);
    expect(root.children).toHaveLength(0);
  });

  it("shows an explicit empty state for a character with no animations", () => {
    const root = document.createElement("div");
    const character = characterWithAnimations([]);
    renderAnimationPlayer(root, character, sffBytes);
    expect(root.textContent).toContain("No animations");
  });

  it("lists every animation as a row of a searchable list, in number order, instead of a select", () => {
    const root = document.createElement("div");
    const character = characterWithAnimations([
      { number: 200, frames: [frame()], loopStart: 0 },
      { number: 100, frames: [frame()], loopStart: 0 },
    ]);
    renderAnimationPlayer(root, character, sffBytes);

    expect(root.querySelector("wuik-select")).toBeNull();
    expect(root.querySelector(".animation-list__search")).not.toBeNull();
    const numbers = Array.from(
      root.querySelectorAll<HTMLElement>(".animation-list__row"),
    ).map((row) => row.dataset.number);
    expect(numbers).toEqual(["100", "200"]);
  });

  it("marks the animation being played in the list and moves the mark when another is chosen", () => {
    const root = document.createElement("div");
    const character = characterWithAnimations([
      { number: 100, frames: [frame()], loopStart: 0 },
      { number: 200, frames: [frame()], loopStart: 0 },
    ]);
    renderAnimationPlayer(root, character, sffBytes);
    const selectedNumbers = (): (string | undefined)[] =>
      Array.from(
        root.querySelectorAll<HTMLElement>(".animation-list__row[selected]"),
      ).map((row) => row.dataset.number);
    expect(selectedNumbers()).toEqual(["100"]);
    selectAnimationNumber(root, "200");
    expect(selectedNumbers()).toEqual(["200"]);
  });

  it("names the states of the character that play an animation in its row", () => {
    const root = document.createElement("div");
    const character = characterWithAnimations([
      { number: 200, frames: [frame()], loopStart: 0 },
    ]);
    character.stateDefs = [
      {
        number: 210,
        type: "S",
        moveType: "A",
        physics: "S",
        anim: 200,
        ctrl: false,
        powerAdd: 0,
        juggle: 0,
        faceP2: false,
        hitDefPersist: false,
        moveHitPersist: false,
        hitCountPersist: false,
        sprPriority: 0,
        headerExprs: {},
        controllers: [],
      },
    ];
    renderAnimationPlayer(root, character, sffBytes);
    const row = root.querySelector(".animation-list__row");
    expect(row?.textContent).toContain("State 210");
  });

  it("shows the frame in a wuik-viewport stage and fits it once drawn, so a big or a small sprite fills it", async () => {
    const root = document.createElement("div");
    renderAnimationPlayer(
      root,
      characterWithAnimations([{ number: 0, frames: [frame()], loopStart: 0 }]),
      sffBytes,
      {
        resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
        drawPixels: vi.fn(),
      },
    );
    const stage = root.querySelector<HTMLElement>(".animation-player__stage");
    expect(stage?.tagName.toLowerCase()).toBe("wuik-viewport");
    const resetToFit = vi.fn();
    Object.assign(stage as HTMLElement, { resetToFit });
    // the first frame was already requested at render: select again to draw with the stub in place
    selectAnimationNumber(root, "0");
    await vi.waitFor(() => expect(resetToFit).toHaveBeenCalled());
    expect(stage?.querySelector("canvas")?.style.width).toBe("");
  });

  it("opens with a section header whose heading matches the sidebar entry", () => {
    const root = document.createElement("div");
    renderAnimationPlayer(
      root,
      characterWithAnimations([{ number: 0, frames: [frame()], loopStart: 0 }]),
      sffBytes,
    );

    const header = root.querySelector("wuik-section-header");
    expect(header?.getAttribute("heading")).toBe("Animation");
    expect(header?.hasAttribute("description")).toBe(false);
    expect(
      header?.querySelector('wuik-help-hint[slot="help"]')?.textContent,
    ).toBe(
      "Play, step and loop any animation frame by frame, with its collision boxes.",
    );
  });

  it("offers the GIF exports in the section header's actions slot", () => {
    const root = document.createElement("div");
    renderAnimationPlayer(
      root,
      characterWithAnimations([{ number: 0, frames: [frame()], loopStart: 0 }]),
      sffBytes,
    );

    const actions = root.querySelector('wuik-section-header [slot="actions"]');
    expect(actions).not.toBeNull();
    expect(
      actions?.querySelector(".animation-player__export-gif"),
    ).toBeInstanceOf(HTMLElement);
  });

  it("decodes and draws the first frame of the first animation by default", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(57, 103)],
    );
    const character = characterWithAnimations([
      {
        number: 0,
        frames: [frame({ group: 0, image: 0 }), frame({ group: 0, image: 1 })],
        loopStart: 0,
      },
    ]);
    renderAnimationPlayer(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });

    await vi.waitFor(() => {
      expect(drawPixels).toHaveBeenCalledTimes(1);
    });
    expect(resolveSpritePixels).toHaveBeenCalledWith(
      sffBytes,
      [[0, 0]],
      null,
      undefined,
    );
    expect(root.textContent).toContain("Frame 1 / 2");
  });

  it("renders a blank frame as empty with a distinct status, no decode attempted", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(57, 103)],
    );
    const character = characterWithAnimations([
      { number: 0, frames: [frame({ group: -1, image: -1 })], loopStart: 0 },
    ]);
    renderAnimationPlayer(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });

    await Promise.resolve();
    expect(resolveSpritePixels).not.toHaveBeenCalled();
    expect(drawPixels).not.toHaveBeenCalled();
    expect(root.textContent).toContain("Blank frame");
    const canvas = root.querySelector<HTMLCanvasElement>(
      ".animation-player__canvas",
    );
    expect(canvas?.hidden).toBe(true);
  });

  it("shows a clear error status instead of a broken image on decode failure", async () => {
    const root = document.createElement("div");
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [
        { ok: false, error: "unsupported pixel format" },
      ],
    );
    const character = characterWithAnimations([
      { number: 0, frames: [frame()], loopStart: 0 },
    ]);
    renderAnimationPlayer(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels: vi.fn(),
    });

    await vi.waitFor(() => {
      expect(root.textContent).toContain("unsupported pixel format");
    });
  });

  it("says in its own words that a frame names a sprite the sprite sheet does not have", async () => {
    const root = document.createElement("div");
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [
        {
          ok: false,
          error: "sprite not found: no sprite at group 500, image 7",
        },
      ],
    );
    const character = characterWithAnimations([
      { number: 0, frames: [frame()], loopStart: 0 },
    ]);
    renderAnimationPlayer(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels: vi.fn(),
    });

    await vi.waitFor(() => {
      expect(
        root.querySelector(".animation-player__preview-status")?.textContent,
      ).toBe(
        "This frame names sprite 500, 7, which the sprite sheet does not have.",
      );
    });
  });

  it("steps forward one frame at a time while paused", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWithAnimations([
      {
        number: 0,
        frames: [frame({ group: 0, image: 0 }), frame({ group: 0, image: 1 })],
        loopStart: 0,
      },
    ]);
    renderAnimationPlayer(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));

    const stepButton = root.querySelector<HTMLElement>(
      ".animation-player__step",
    );
    stepButton?.click();

    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(2));
    expect(resolveSpritePixels).toHaveBeenLastCalledWith(
      sffBytes,
      [[0, 1]],
      null,
      undefined,
    );
    expect(root.textContent).toContain("Frame 2 / 2");
  });

  it("disables the step button while playing", async () => {
    const root = document.createElement("div");
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWithAnimations([
      { number: 0, frames: [frame(), frame()], loopStart: 0 },
    ]);
    renderAnimationPlayer(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels: vi.fn(),
    });
    await vi.waitFor(() =>
      expect(resolveSpritePixels).toHaveBeenCalledTimes(1),
    );

    const playButton = root.querySelector<HTMLElement>(
      ".animation-player__play-pause",
    );
    const stepButton = root.querySelector<HTMLElement>(
      ".animation-player__step",
    );
    expect(stepButton?.hasAttribute("disabled")).toBe(false);
    playButton?.click();
    expect(stepButton?.hasAttribute("disabled")).toBe(true);
    expect(playButton?.hasAttribute("pressed")).toBe(true);
    expect(playButton?.textContent).toContain("Pause");
  });

  it("advances frames automatically on Play, honoring each frame's own timing", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWithAnimations([
      {
        number: 0,
        frames: [
          frame({ group: 0, image: 0, time: 3 }),
          frame({ group: 0, image: 1, time: 5 }),
        ],
        loopStart: 0,
      },
    ]);
    renderAnimationPlayer(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));

    root.querySelector<HTMLElement>(".animation-player__play-pause")?.click();

    // Not yet elapsed: still on frame 1.
    await vi.advanceTimersByTimeAsync(3 * MS_PER_TICK - 1);
    expect(drawPixels).toHaveBeenCalledTimes(1);

    // Frame 1's hold elapses -> advances to frame 2.
    await vi.advanceTimersByTimeAsync(1);
    expect(drawPixels).toHaveBeenCalledTimes(2);
    expect(root.textContent).toContain("Frame 2 / 2");

    // Frame 2's hold elapses, not looping -> stops on the last frame.
    await vi.advanceTimersByTimeAsync(5 * MS_PER_TICK);
    expect(drawPixels).toHaveBeenCalledTimes(2);
    const playButton = root.querySelector<HTMLElement>(
      ".animation-player__play-pause",
    );
    expect(playButton?.hasAttribute("pressed")).toBe(false);
    expect(playButton?.textContent).toContain("Play");
  });

  it("wraps back to loopStart when the loop checkbox is checked", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWithAnimations([
      {
        number: 0,
        frames: [
          frame({ group: 0, image: 0, time: 1 }),
          frame({ group: 0, image: 1, time: 1 }),
        ],
        loopStart: 1,
      },
    ]);
    renderAnimationPlayer(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));

    toggleSwitch(root, "animation-player__loop", true);
    root.querySelector<HTMLElement>(".animation-player__play-pause")?.click();

    await vi.advanceTimersByTimeAsync(MS_PER_TICK); // -> frame 2
    await vi.advanceTimersByTimeAsync(MS_PER_TICK); // -> wraps to loopStart (frame 2, index 1)

    expect(root.textContent).toContain("Frame 2 / 2");
    const playButton = root.querySelector<HTMLElement>(
      ".animation-player__play-pause",
    );
    expect(playButton?.hasAttribute("pressed")).toBe(true);
  });

  it("resets to frame 1, paused, when a different animation is selected mid-playback", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWithAnimations([
      {
        number: 0,
        frames: [frame({ time: 5 }), frame({ time: 5 })],
        loopStart: 0,
      },
      { number: 1, frames: [frame({ time: 5 })], loopStart: 0 },
    ]);
    renderAnimationPlayer(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));

    root.querySelector<HTMLElement>(".animation-player__play-pause")?.click();

    selectAnimationNumber(root, "1");

    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(2));
    expect(root.textContent).toContain("Frame 1 / 1");
    const playButton = root.querySelector<HTMLElement>(
      ".animation-player__play-pause",
    );
    expect(playButton?.hasAttribute("pressed")).toBe(false);

    // No further advance scheduled from the old animation's timer.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(drawPixels).toHaveBeenCalledTimes(2);
  });

  it("discards a slower, superseded decode instead of overwriting a newer frame's preview", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const first = deferred<SpritePixelResult[]>();
    const second = deferred<SpritePixelResult[]>();
    let callCount = 0;
    const resolveSpritePixels = vi.fn(async () => {
      callCount += 1;
      return callCount === 1 ? first.promise : second.promise;
    });
    const character = characterWithAnimations([
      {
        number: 0,
        frames: [frame({ group: 0, image: 0 }), frame({ group: 0, image: 1 })],
        loopStart: 0,
      },
    ]);
    renderAnimationPlayer(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });

    root.querySelector<HTMLElement>(".animation-player__step")?.click();

    second.resolve([okResult(20, 20)]);
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));

    first.resolve([okResult(57, 103)]);
    await Promise.resolve();
    await Promise.resolve();

    expect(drawPixels).toHaveBeenCalledTimes(1);
    expect(drawPixels.mock.calls[0][2]).toBe(20);
  });

  it("draws the collision box overlay only while the toggle is checked", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const drawClsnOverlay = vi.fn();
    const clsn1: ClsnBox[] = [{ left: -2, top: -3, right: 2, bottom: 0 }];
    const clsn2: ClsnBox[] = [{ left: -4, top: -5, right: 4, bottom: 0 }];
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWithAnimations([
      {
        number: 0,
        frames: [frame({ group: 0, image: 1, clsn1, clsn2 })],
        loopStart: 0,
      },
    ]);
    renderAnimationPlayer(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels,
      drawClsnOverlay,
    });
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));
    expect(drawClsnOverlay).not.toHaveBeenCalled();

    toggleSwitch(root, "animation-player__collision", true);

    await vi.waitFor(() => expect(drawClsnOverlay).toHaveBeenCalledTimes(1));
    const [canvasArg, clsn1Arg, clsn2Arg, axisXArg, axisYArg] =
      drawClsnOverlay.mock.calls[0];
    expect(canvasArg).toBeInstanceOf(HTMLCanvasElement);
    expect(clsn1Arg).toEqual(clsn1);
    expect(clsn2Arg).toEqual(clsn2);
    // The 4 pixels of the axis mark and the stage margin of 8 above it.
    expect(axisXArg).toBe(18);
    expect(axisYArg).toBe(18);
  });

  it("builds the loop and collision toggles as wuik-switch elements carrying their own visible label", () => {
    const root = document.createElement("div");
    const character = characterWithAnimations([
      { number: 0, frames: [frame()], loopStart: 0 },
    ]);
    renderAnimationPlayer(root, character, sffBytes);

    const labels = new Map([
      ["animation-player__loop", "Loop"],
      ["animation-player__collision", "Show collision boxes"],
    ]);
    for (const [className, label] of labels) {
      const toggle = root.querySelector(`.${className}`);
      expect(toggle?.tagName.toLowerCase()).toBe("wuik-switch");
      expect(toggle?.getAttribute("label")).toBe(label);
    }
  });

  it("replaces all previous content and state when called again with a different character", () => {
    const root = document.createElement("div");
    renderAnimationPlayer(
      root,
      characterWithAnimations([{ number: 0, frames: [frame()], loopStart: 0 }]),
      sffBytes,
    );
    renderAnimationPlayer(root, null, null);
    expect(root.children).toHaveLength(0);
  });

  describe("GIF export (backlog item 014)", () => {
    it("mounts Export GIF / Export Stand controls when a character with animations is loaded", () => {
      const root = document.createElement("div");
      renderAnimationPlayer(
        root,
        characterWithAnimations([
          { number: 0, frames: [frame()], loopStart: 0 },
        ]),
        sffBytes,
      );
      expect(
        root.querySelector(".animation-player__export-gif"),
      ).not.toBeNull();
      expect(
        root.querySelector(".animation-player__export-stand"),
      ).not.toBeNull();
    });

    it("mounts no export controls for a character with no animations", () => {
      const root = document.createElement("div");
      renderAnimationPlayer(root, characterWithAnimations([]), sffBytes);
      expect(root.querySelector(".animation-player__export-gif")).toBeNull();
      expect(root.querySelector(".animation-player__export-stand")).toBeNull();
    });

    it("exports the animation currently selected in the list, not just the first one", async () => {
      const root = document.createElement("div");
      const encodeAnimationGif = vi
        .fn()
        .mockResolvedValue({ ok: true, bytes: new Uint8Array([1]) });
      const character = characterWithAnimations([
        { number: 0, frames: [frame()], loopStart: 0 },
        { number: 5, frames: [frame()], loopStart: 0 },
      ]);
      renderAnimationPlayer(root, character, sffBytes, {
        encodeAnimationGif,
        triggerDownload: vi.fn(),
      });

      selectAnimationNumber(root, "5");

      root.querySelector<HTMLElement>(".animation-player__export-gif")?.click();
      await vi.advanceTimersByTimeAsync(0);

      expect(encodeAnimationGif).toHaveBeenCalledWith(
        sffBytes,
        character,
        expect.objectContaining({ number: 5 }),
        null,
        expect.anything(),
      );
    });

    it("exports with the palette override currently applied via setPaletteOverride", async () => {
      const root = document.createElement("div");
      const encodeAnimationGif = vi
        .fn()
        .mockResolvedValue({ ok: true, bytes: new Uint8Array([1]) });
      const character = characterWithAnimations([
        { number: 0, frames: [frame()], loopStart: 0 },
      ]);
      const handle = renderAnimationPlayer(root, character, sffBytes, {
        encodeAnimationGif,
        triggerDownload: vi.fn(),
      });

      const override = new Uint8Array([7, 7, 7]);
      handle.setPaletteOverride(override);

      root.querySelector<HTMLElement>(".animation-player__export-gif")?.click();
      await vi.advanceTimersByTimeAsync(0);

      expect(encodeAnimationGif).toHaveBeenCalledWith(
        sffBytes,
        character,
        expect.anything(),
        override,
        expect.anything(),
      );
    });
  });

  describe("pause() (backlog item 020 — auto-pause when the section is hidden)", () => {
    it("stops an in-progress playback at the current frame and shows the paused control state", async () => {
      const root = document.createElement("div");
      const drawPixels = vi.fn();
      const resolveSpritePixels = vi.fn(
        async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
      );
      const character = characterWithAnimations([
        {
          number: 0,
          frames: [
            frame({ group: 0, image: 0, time: 3 }),
            frame({ group: 0, image: 1, time: 5 }),
          ],
          loopStart: 0,
        },
      ]);
      const handle = renderAnimationPlayer(root, character, sffBytes, {
        resolveSpritePixels,
        drawPixels,
      });
      await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));

      root.querySelector<HTMLElement>(".animation-player__play-pause")?.click();
      await vi.advanceTimersByTimeAsync(3 * MS_PER_TICK);
      expect(root.textContent).toContain("Frame 2 / 2");

      handle.pause();

      const playButton = root.querySelector<HTMLElement>(
        ".animation-player__play-pause",
      );
      expect(playButton?.hasAttribute("pressed")).toBe(false);
      expect(playButton?.textContent).toContain("Play");

      // The pending tick for frame 2's own 5-tick hold must not fire and
      // advance further (or wrap, if looping) once paused.
      await vi.advanceTimersByTimeAsync(50 * MS_PER_TICK);
      expect(root.textContent).toContain("Frame 2 / 2");
      expect(drawPixels).toHaveBeenCalledTimes(2);
    });

    it("is a no-op when playback is already paused", async () => {
      const root = document.createElement("div");
      const drawPixels = vi.fn();
      const resolveSpritePixels = vi.fn(
        async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
      );
      const character = characterWithAnimations([
        { number: 0, frames: [frame(), frame()], loopStart: 0 },
      ]);
      const handle = renderAnimationPlayer(root, character, sffBytes, {
        resolveSpritePixels,
        drawPixels,
      });
      await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));

      expect(() => handle.pause()).not.toThrow();
      expect(root.textContent).toContain("Frame 1 / 2");
      const playButton = root.querySelector<HTMLElement>(
        ".animation-player__play-pause",
      );
      expect(playButton?.textContent).toContain("Play");
    });

    it("does not decode or draw a new frame as a side effect of pausing", async () => {
      const root = document.createElement("div");
      const drawPixels = vi.fn();
      const resolveSpritePixels = vi.fn(
        async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
      );
      const character = characterWithAnimations([
        {
          number: 0,
          frames: [frame({ time: 3 }), frame({ time: 3 })],
          loopStart: 0,
        },
      ]);
      const handle = renderAnimationPlayer(root, character, sffBytes, {
        resolveSpritePixels,
        drawPixels,
      });
      await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));

      root.querySelector<HTMLElement>(".animation-player__play-pause")?.click();
      handle.pause();

      expect(drawPixels).toHaveBeenCalledTimes(1);
      expect(resolveSpritePixels).toHaveBeenCalledTimes(1);
    });
  });

  describe("beginner-mode collision-box tooltip (backlog item 022)", () => {
    afterEach(() => {
      resetPreferencesForTests();
    });

    function characterWithOneFrame(): CharacterData {
      return characterWithAnimations([
        { number: 0, frames: [frame()], loopStart: 0 },
      ]);
    }

    it("keeps the info icon hidden when beginner mode is off", () => {
      const root = document.createElement("div");
      renderAnimationPlayer(root, characterWithOneFrame(), sffBytes, {
        resolveSpritePixels: vi.fn(async () => [okResult(57, 103)]),
      });

      expect(root.querySelector<HTMLElement>(".info-tooltip")?.hidden).toBe(
        true,
      );
    });

    it("shows an info icon explaining collision boxes, next to the toggle, when beginner mode is on", () => {
      setBeginnerMode(true);
      const root = document.createElement("div");
      renderAnimationPlayer(root, characterWithOneFrame(), sffBytes, {
        resolveSpritePixels: vi.fn(async () => [okResult(57, 103)]),
      });

      const toggle = root.querySelector(".animation-player__collision");
      const tooltip =
        toggle?.parentElement?.querySelector<HTMLElement>(".info-tooltip");
      expect(tooltip?.hidden).toBe(false);
      expect(tooltip?.textContent).toContain("Attack (red)");
    });

    it("does not leak a stale subscription across repeated renders", () => {
      const root = document.createElement("div");
      const options = {
        resolveSpritePixels: vi.fn(async () => [okResult(57, 103)]),
      };
      renderAnimationPlayer(root, characterWithOneFrame(), sffBytes, options);
      renderAnimationPlayer(root, characterWithOneFrame(), sffBytes, options);

      setBeginnerMode(true);

      expect(root.querySelectorAll(".info-tooltip")).toHaveLength(1);
    });
  });
});

describe("one box for the whole animation (backlog item 031)", () => {
  // Sprite (0,0): 57x103, axis (25,99). Sprite (0,1): 20x20, axis (10,10).
  // Frame 1 draws sprite (0,0) at offset (0,0): left -25, top -99, right 32, bottom 4.
  // Frame 2 draws sprite (0,1) at offset (30,-60): left 20, top -70, right 40, bottom -50.
  // Union with the room kept for the axis mark (-4..5 around the origin): left -25, right 40,
  // top -99, bottom 5 -> 65 x 104, origin (25, 99).
  // Frame 2's rectangle sits at x = 20 + 25 = 45, y = -70 + 99 = 29 in the box.
  const twoFrameAnimation: Animation = {
    number: 0,
    frames: [
      frame({ group: 0, image: 0, x: 0, y: 0 }),
      frame({ group: 0, image: 1, x: 30, y: -60 }),
    ],
    loopStart: 0,
  };

  function mount(animations: Animation[] = [twoFrameAnimation]) {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (
        _sff: Uint8Array,
        requests: readonly (readonly [number, number])[],
      ): Promise<SpritePixelResult[]> =>
        requests.map(([, image]) =>
          image === 0 ? okResult(57, 103) : okResult(20, 20),
        ),
    );
    renderAnimationPlayer(root, characterWithAnimations(animations), sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });
    const stage = root.querySelector<HTMLElement>(".animation-player__stage");
    if (!stage) throw new Error("stage not found");
    const resetToFit = vi.fn();
    Object.assign(stage, { resetToFit });
    return { root, drawPixels, resetToFit };
  }

  function step(root: HTMLElement): void {
    root.querySelector<HTMLElement>(".animation-player__step")?.click();
  }

  it("draws every frame on the same box, each at its own place, whatever the sprite sizes", async () => {
    const { root, drawPixels } = mount();
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));
    step(root);
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(2));

    const [first, second] = drawPixels.mock.calls.map((call) => call[4]);
    // The sprites' own box (65 by 104, axis at 25, 99) and the stage margin of 8 on every side.
    const box = { width: 81, height: 120, originX: 33, originY: 107 };
    expect(first.box).toMatchObject(box);
    expect(second.box).toMatchObject(box);
    expect(first.placement).toEqual({
      x: 8,
      y: 8,
      width: 57,
      height: 103,
      flipH: false,
      flipV: false,
    });
    expect(second.placement).toEqual({
      x: 53,
      y: 37,
      width: 20,
      height: 20,
      flipH: false,
      flipV: false,
    });
  });

  it("fits the viewport once for the animation, not at every frame, so a zoom made by hand stays", async () => {
    const { root, drawPixels, resetToFit } = mount();
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));
    step(root);
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(2));

    expect(resetToFit).toHaveBeenCalledTimes(1);
  });

  it("fits again, with the new animation's own box, when another animation is chosen", async () => {
    const other: Animation = {
      number: 1,
      frames: [frame({ group: 0, image: 1, x: 0, y: 0 })],
      loopStart: 0,
    };
    const { root, drawPixels, resetToFit } = mount([twoFrameAnimation, other]);
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));

    selectAnimationNumber(root, "1");
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(2));

    expect(resetToFit).toHaveBeenCalledTimes(2);
    // 20x20, axis (10,10), with the origin: the sprite and 8 pixels of margin on every side.
    expect(drawPixels.mock.calls[1][4].box).toMatchObject({
      width: 36,
      height: 36,
      originX: 18,
      originY: 18,
    });
  });

  it("widens the box and fits again when the collision boxes are shown, so they fit the stage too", async () => {
    const withClsn: Animation = {
      number: 0,
      frames: [
        frame({
          group: 0,
          image: 0,
          clsn1: [{ left: 0, top: -90, right: 80, bottom: -60 }],
        }),
      ],
      loopStart: 0,
    };
    const { root, drawPixels, resetToFit } = mount([withClsn]);
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));
    // sprite -25..32, clsn 0..80 -> 105 wide when shown, 57 when not
    expect(drawPixels.mock.calls[0][4].box.width).toBe(73);

    toggleSwitch(root, "animation-player__collision", true);
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(2));

    expect(drawPixels.mock.calls[1][4].box.width).toBe(121);
    expect(resetToFit).toHaveBeenCalledTimes(2);
  });

  it("hangs the collision boxes from the box's fixed origin, not from the frame's sprite", async () => {
    const drawClsnOverlay = vi.fn();
    const root = document.createElement("div");
    renderAnimationPlayer(
      root,
      characterWithAnimations([twoFrameAnimation]),
      sffBytes,
      {
        resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
        drawPixels: vi.fn(),
        drawClsnOverlay,
      },
    );
    toggleSwitch(root, "animation-player__collision", true);
    await vi.waitFor(() => expect(drawClsnOverlay).toHaveBeenCalled());

    const [, , , axisX, axisY] = drawClsnOverlay.mock.calls[0];
    expect([axisX, axisY]).toEqual([33, 107]);
  });
});

describe("the frame shown while the next one decodes (item 031 follow-up)", () => {
  const three: Animation = {
    number: 0,
    frames: [
      frame({ group: 0, image: 0 }),
      frame({ group: 0, image: 1 }),
      frame({ group: 0, image: 0 }),
    ],
    loopStart: 0,
  };

  function mountWithDeferredDecodes() {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const pending: ReturnType<typeof deferred<SpritePixelResult[]>>[] = [];
    const resolveSpritePixels = vi.fn(() => {
      const next = deferred<SpritePixelResult[]>();
      pending.push(next);
      return next.promise;
    });
    renderAnimationPlayer(root, characterWithAnimations([three]), sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });
    const canvas = root.querySelector<HTMLCanvasElement>(
      ".animation-player__canvas",
    );
    const status = root.querySelector<HTMLElement>(
      ".animation-player__preview-status",
    );
    if (!canvas || !status) throw new Error("stage not found");
    return { root, drawPixels, pending, canvas, status };
  }

  it("keeps the frame on screen, and says nothing, while the next frame decodes", async () => {
    const { root, drawPixels, pending, canvas, status } =
      mountWithDeferredDecodes();
    pending[0].resolve([okResult(57, 103)]);
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));
    expect(canvas.hidden).toBe(false);

    root.querySelector<HTMLElement>(".animation-player__step")?.click();

    expect(pending).toHaveLength(2);
    expect(canvas.hidden).toBe(false);
    expect(status.textContent).toBe("");
  });

  it("still says Loading while the very first frame decodes, when nothing is shown yet", () => {
    const { canvas, status } = mountWithDeferredDecodes();

    expect(canvas.hidden).toBe(true);
    expect(status.textContent).toBe("Loading…");
  });

  it("never lets a late decode overwrite a newer frame", async () => {
    const { root, drawPixels, pending } = mountWithDeferredDecodes();
    pending[0].resolve([okResult(57, 103)]);
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));

    const step = root.querySelector<HTMLElement>(".animation-player__step");
    step?.click(); // frame 2, decode pending
    step?.click(); // frame 3, decode pending
    pending[2].resolve([okResult(57, 103)]);
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(2));
    pending[1].resolve([okResult(20, 20)]); // the late one
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(drawPixels).toHaveBeenCalledTimes(2);
  });

  it("shows nothing for a frame whose sprite cannot be decoded, as before", async () => {
    const { root, drawPixels, pending, canvas } = mountWithDeferredDecodes();
    pending[0].resolve([okResult(57, 103)]);
    await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));

    root.querySelector<HTMLElement>(".animation-player__step")?.click();
    pending[1].resolve([{ ok: false, error: "no such sprite" }]);
    await vi.waitFor(() => expect(canvas.hidden).toBe(true));
  });
  describe("renderAnimationPlayer: links to the other sections", () => {
    function navigation(canOpen: (target: unknown) => boolean = () => true) {
      const opened: unknown[] = [];
      const nav: SectionNavigation = {
        canOpen: canOpen as SectionNavigation["canOpen"],
        open: (target, from) => {
          opened.push([target, from]);
        },
        onChange: () => () => undefined,
      };
      return { nav, opened };
    }

    function withStates() {
      const character = characterWithAnimations([
        {
          number: 0,
          frames: [
            frame({ group: 0, image: 0 }),
            frame({ group: 0, image: 1 }),
          ],
          loopStart: 0,
        },
        { number: 200, frames: [frame({ group: 0, image: 1 })], loopStart: 0 },
      ]);
      character.stateDefs = [20, 21].map((number) => ({
        number,
        type: "S" as const,
        moveType: "I" as const,
        physics: "S" as const,
        anim: 200,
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
      }));
      return character;
    }

    it("names the states that play the animation chosen, each a link to the Commands section", () => {
      const root = document.createElement("div");
      const { nav, opened } = navigation();
      renderAnimationPlayer(root, withStates(), sffBytes, { navigation: nav });
      selectAnimationNumber(root, "200");
      const states = root.querySelector(".animation-player__states");
      expect(states?.textContent).toBe("Played by states 20, 21.");
      const links = states?.querySelectorAll("a") ?? [];
      expect([...links].map((link) => link.getAttribute("href"))).toEqual([
        "#commands/20",
        "#commands/21",
      ]);
      links[1]?.click();
      expect(opened).toEqual([
        [{ section: "commands", state: 21 }, "animation:state:21"],
      ]);
    });

    it("says when no state plays the animation", () => {
      const root = document.createElement("div");
      renderAnimationPlayer(root, withStates(), sffBytes, {
        navigation: navigation().nav,
      });
      expect(root.querySelector(".animation-player__states")?.textContent).toBe(
        "No state plays this animation.",
      );
    });

    it("names the sprite of the frame shown, a link to the Sprites section", () => {
      const root = document.createElement("div");
      const { nav, opened } = navigation();
      renderAnimationPlayer(root, withStates(), sffBytes, { navigation: nav });
      const link = root.querySelector<HTMLElement>(
        ".animation-player__sprite a",
      );
      expect(link?.textContent).toBe("0, 0");
      link?.click();
      expect(opened).toEqual([
        [{ section: "sprites", group: 0, image: 0 }, "animation:sprite"],
      ]);
    });

    it("follows the frame: the sprite named is the one on screen", async () => {
      vi.useFakeTimers();
      try {
        const root = document.createElement("div");
        renderAnimationPlayer(root, withStates(), sffBytes, {
          navigation: navigation().nav,
          resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
          drawPixels: vi.fn(),
        });
        root.querySelector<HTMLElement>(".animation-player__step")?.click();
        expect(
          root.querySelector(".animation-player__sprite")?.textContent,
        ).toContain("0, 1");
      } finally {
        vi.useRealTimers();
      }
    });

    it("leaves a name plain when nothing is behind it", () => {
      const root = document.createElement("div");
      const { nav } = navigation(
        (target) => (target as { section: string }).section !== "sprites",
      );
      renderAnimationPlayer(root, withStates(), sffBytes, { navigation: nav });
      selectAnimationNumber(root, "200");
      expect(root.querySelectorAll(".animation-player__states a")).toHaveLength(
        2,
      );
      expect(root.querySelector(".animation-player__sprite a")).toBeNull();
      expect(
        root.querySelector(".animation-player__sprite")?.textContent,
      ).toContain("0, 1");
    });

    it("shows no link at all for a section given no navigation", () => {
      const root = document.createElement("div");
      renderAnimationPlayer(root, withStates(), sffBytes);
      expect(root.querySelector(".animation-player__refs a")).toBeNull();
    });

    it("is told an animation to show, which it chooses and puts in sight", () => {
      const root = document.createElement("div");
      const handle = renderAnimationPlayer(root, withStates(), sffBytes, {
        navigation: navigation().nav,
      });
      expect(handle.hasAnimation(200)).toBe(true);
      expect(handle.hasAnimation(999)).toBe(false);
      expect(handle.showAnimation(200)).toBe(true);
      expect(
        root
          .querySelector(".animation-list__row[selected]")
          ?.getAttribute("data-number"),
      ).toBe("200");
      expect(
        root.querySelector(".animation-player__frame-counter")?.textContent,
      ).toBe("Frame 1 / 1");
      expect(handle.showAnimation(999)).toBe(false);
    });
  });
  describe("renderAnimationPlayer: the sounds of an animation", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    function sound(value: string, line: string): Controller {
      return {
        type: "PlaySnd",
        triggers: [line],
        triggerAll: [],
        triggerGroups: [[line]],
        parameters: { value },
      };
    }

    function withSounds() {
      const character = characterWithAnimations([
        {
          number: 200,
          frames: [frame({ time: 3 }), frame({ time: 3 })],
          loopStart: 0,
        },
      ]);
      character.stateDefs = [
        {
          number: 210,
          type: "S",
          moveType: "A",
          physics: "S",
          anim: 200,
          ctrl: false,
          powerAdd: 0,
          juggle: 0,
          faceP2: false,
          hitDefPersist: false,
          moveHitPersist: false,
          hitCountPersist: false,
          sprPriority: 0,
          headerExprs: {},
          controllers: [
            sound("5, 0", "AnimElem = 2"),
            sound("5, 1", "Time = 0"),
            sound("5, 2", "MoveHit"),
          ],
        },
      ];
      return character;
    }

    function render(play: ((g: number, s: number) => void) | undefined) {
      const root = document.createElement("div");
      renderAnimationPlayer(root, withSounds(), sffBytes, {
        soundEffects: play === undefined ? undefined : { play },
        resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
        drawPixels: vi.fn(),
      });
      return root;
    }

    function switchOn(root: HTMLElement): void {
      const toggle = root.querySelector<HTMLElement & { checked: boolean }>(
        ".sounds-switch wuik-switch",
      );
      if (toggle === null) throw new Error("no switch");
      toggle.checked = true;
      toggle.dispatchEvent(
        new CustomEvent("wuik-change", {
          detail: { checked: true, indeterminate: false },
          bubbles: true,
        }),
      );
    }

    const press = (root: HTMLElement, className: string): void =>
      root.querySelector<HTMLElement>(`.${className}`)?.click();

    it("has the switch only when the character's sounds can be played, off to begin with", () => {
      expect(
        render(undefined)
          .querySelector(".sounds-switch")
          ?.hasAttribute("hidden"),
      ).toBe(true);
      const play = vi.fn();
      const root = render(play);
      expect(root.querySelector(".sounds-switch")?.hasAttribute("hidden")).toBe(
        false,
      );
      press(root, "animation-player__play-pause");
      vi.advanceTimersByTime(2000);
      expect(play).not.toHaveBeenCalled();
    });

    it("plays the sounds of the states that play the animation, at their tick and at their frame, once the switch is on and Play is pressed", async () => {
      const play = vi.fn();
      const root = render(play);
      switchOn(root);
      press(root, "animation-player__play-pause");
      await vi.advanceTimersByTimeAsync(1);
      expect(play).toHaveBeenCalledWith(5, 1);
      expect(play).not.toHaveBeenCalledWith(5, 0);
      await vi.advanceTimersByTimeAsync(3 * MS_PER_TICK);
      expect(play).toHaveBeenCalledWith(5, 0);
      expect(play).not.toHaveBeenCalledWith(5, 2);
    });

    it("plays no more sounds once paused", async () => {
      const play = vi.fn();
      const root = render(play);
      switchOn(root);
      press(root, "animation-player__play-pause");
      await vi.advanceTimersByTimeAsync(1);
      press(root, "animation-player__play-pause");
      play.mockClear();
      await vi.advanceTimersByTimeAsync(2000);
      expect(play).not.toHaveBeenCalled();
    });

    it("says once what it cannot place", () => {
      const root = render(vi.fn());
      switchOn(root);
      expect(root.querySelector(".sounds-switch__note")?.textContent).toBe(
        "1 sound depends on a condition or an expression, and is not played.",
      );
    });
  });
  describe("renderAnimationPlayer: a 3D character", () => {
    const info = {
      clips: [{ name: "idle", duration: 1 }],
      variants: ["pal1", "pal2"],
      character: { scale: 96, groundOrigin: [0, 0, 0], rootBone: "root" },
    } as const;
    const clsn1: ClsnBox[] = [{ left: 10, top: -60, right: 40, bottom: -40 }];

    function pose3d(withModel = true): CharacterData {
      const character = characterWithAnimations([
        {
          number: 0,
          frames: [
            frame({
              group: -1,
              image: -1,
              time: 6,
              clsn1,
              pose: { clip: "idle", tick: 0 },
            }),
            frame({
              group: -1,
              image: -1,
              time: 6,
              clsn1,
              pose: { clip: "idle", tick: 6 },
            }),
          ],
          loopStart: 0,
        },
      ]);
      if (withModel) {
        character.model3d = { bytes: new Uint8Array([1]), info: info as never };
      } else {
        character.model3dError = "The model hero.glb is not in the folder.";
      }
      return character;
    }

    function render(character: CharacterData) {
      const root = document.createElement("div");
      const renderModelFrame = vi.fn().mockResolvedValue(undefined);
      const measureModelExtent = vi
        .fn()
        .mockResolvedValue({ left: -30, top: -170, right: 40, bottom: 0 });
      const drawClsnOverlay = vi.fn();
      const drawPixels = vi.fn();
      const resolveSpritePixels = vi.fn();
      const handle = renderAnimationPlayer(root, character, sffBytes, {
        renderModelFrame,
        measureModelExtent,
        drawClsnOverlay,
        drawPixels,
        resolveSpritePixels,
      });
      return {
        root,
        handle,
        renderModelFrame,
        measureModelExtent,
        drawClsnOverlay,
        drawPixels,
        resolveSpritePixels,
      };
    }

    it("draws the pose of the frame with the model, not a sprite", async () => {
      const {
        renderModelFrame,
        measureModelExtent,
        drawPixels,
        resolveSpritePixels,
        root,
      } = render(pose3d());
      await vi.waitFor(() => expect(renderModelFrame).toHaveBeenCalledTimes(1));
      expect(renderModelFrame.mock.calls[0][2]).toMatchObject({
        clip: "idle",
        tick: 0,
        facing: 1,
        paletteSlot: 1,
      });
      // The view is the extent of the whole action with the axis and a margin: the same for every frame.
      expect(renderModelFrame.mock.calls[0][2].view).toMatchObject({
        left: -36,
        top: -176,
        width: 82,
        height: 182,
      });
      expect(measureModelExtent.mock.calls[0][1]).toEqual([
        { clip: "idle", tick: 0 },
        { clip: "idle", tick: 6 },
      ]);
      expect(drawPixels).not.toHaveBeenCalled();
      expect(resolveSpritePixels).not.toHaveBeenCalled();
      await vi.waitFor(() =>
        expect(
          root.querySelector<HTMLElement>(".animation-player__canvas")?.hidden,
        ).toBe(false),
      );
    });

    it("hangs the collision boxes from the model's axis once they are shown", async () => {
      const { root, renderModelFrame, drawClsnOverlay } = render(pose3d());
      await vi.waitFor(() => expect(renderModelFrame).toHaveBeenCalled());
      toggleSwitch(root, "animation-player__collision", true);
      await vi.waitFor(() => expect(drawClsnOverlay).toHaveBeenCalled());
      const [, clsn1Arg, , axisX, axisY, scale] =
        drawClsnOverlay.mock.calls.at(-1) ?? [];
      expect(clsn1Arg).toEqual(clsn1);
      // The boxes hang from the axis of the model drawn: its place in the
      // view (36 and 176 units from the left and top), at the view's resolution.
      expect(scale).toBeGreaterThanOrEqual(1);
      expect(axisX).toBe(36 * scale);
      expect(axisY).toBe(176 * scale);
    });

    it("turns the model with a facing switch, and mirrors the boxes with it", async () => {
      const { root, renderModelFrame, drawClsnOverlay } = render(pose3d());
      await vi.waitFor(() => expect(renderModelFrame).toHaveBeenCalled());
      toggleSwitch(root, "animation-player__collision", true);
      toggleSwitch(root, "animation-player__facing", true);
      await vi.waitFor(() =>
        expect(renderModelFrame.mock.calls.at(-1)?.[2].facing).toBe(-1),
      );
      await vi.waitFor(() => {
        const last = drawClsnOverlay.mock.calls.at(-1);
        expect(last?.[1]).toEqual([
          { left: -40, top: -60, right: -10, bottom: -40 },
        ]);
      });
    });

    it("draws the model with the palette variant it is given", async () => {
      const { handle, renderModelFrame } = render(pose3d());
      await vi.waitFor(() => expect(renderModelFrame).toHaveBeenCalledTimes(1));
      handle.setPaletteSlot(2);
      await vi.waitFor(() =>
        expect(renderModelFrame.mock.calls.at(-1)?.[2].paletteSlot).toBe(2),
      );
    });

    it("has no facing switch for a sprite character", () => {
      const root = document.createElement("div");
      renderAnimationPlayer(
        root,
        characterWithAnimations([
          { number: 0, frames: [frame()], loopStart: 0 },
        ]),
        sffBytes,
        {
          resolveSpritePixels: async () => [okResult(20, 20)],
          drawPixels: vi.fn(),
        },
      );
      expect(root.querySelector(".animation-player__facing")).toBeNull();
    });

    it("says why when the model is missing, and draws nothing", async () => {
      const { root, renderModelFrame } = render(pose3d(false));
      await vi.waitFor(() =>
        expect(
          root.querySelector(".animation-player__preview-status")?.textContent,
        ).toContain("The model hero.glb is not in the folder."),
      );
      expect(renderModelFrame).not.toHaveBeenCalled();
    });
  });

  describe("renderAnimationPlayer: see the source of the states that play it", () => {
    it("offers the source of those states when the shell can show it", () => {
      const root = document.createElement("div");
      const show = vi.fn();
      const character = characterWithAnimations([
        { number: 5, frames: [frame()], loopStart: 0 },
      ]);
      character.stateDefs = [
        {
          number: 7,
          anim: 5,
          headerExprs: {},
          controllers: [],
        } as never,
      ];
      renderAnimationPlayer(root, character, sffBytes, {
        resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
        drawPixels: vi.fn(),
        showStateSource: show,
      });
      root.querySelector<HTMLElement>(".animation-player__source")?.click();
      expect(show).toHaveBeenCalledWith([7]);
    });

    it("has no button when no state plays the animation", () => {
      const root = document.createElement("div");
      renderAnimationPlayer(
        root,
        characterWithAnimations([
          { number: 0, frames: [frame()], loopStart: 0 },
        ]),
        sffBytes,
        {
          resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
          drawPixels: vi.fn(),
          showStateSource: vi.fn(),
        },
      );
      expect(root.querySelector(".animation-player__source")).toBeNull();
    });
  });

  describe("see the source of the animation", () => {
    function open(show: (animation: number, frame: number) => void) {
      const root = document.createElement("div");
      const character = characterWithAnimations([
        {
          number: 5,
          frames: [frame(), frame(), frame()],
          loopStart: 0,
        },
      ]);
      renderAnimationPlayer(root, character, sffBytes, {
        resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
        drawPixels: vi.fn(),
        showAnimationSource: show,
      });
      return root;
    }

    it("opens the lines of the animation on the frame that is shown", () => {
      const show = vi.fn();
      const root = open(show);
      const button = root.querySelector<HTMLElement>(
        ".animation-player__animation-source",
      );
      button?.click();
      expect(show).toHaveBeenLastCalledWith(5, 0);
      root.querySelector<HTMLElement>(".animation-player__step")?.click();
      button?.click();
      expect(show).toHaveBeenLastCalledWith(5, 1);
    });

    it("has no button when the page gives no way to show a source", () => {
      const root = document.createElement("div");
      renderAnimationPlayer(
        root,
        characterWithAnimations([
          { number: 5, frames: [frame()], loopStart: 0 },
        ]),
        sffBytes,
        {
          resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
          drawPixels: vi.fn(),
        },
      );
      expect(
        root.querySelector(".animation-player__animation-source"),
      ).toBeNull();
    });
  });

  describe("onion skin: the frames beside the one shown", () => {
    function open(frames: Frame[]) {
      const root = document.createElement("div");
      const drawOnion = vi.fn();
      const resolveSpritePixels = vi.fn(
        async (
          _sff: Uint8Array,
          requests: readonly (readonly [number, number])[],
        ): Promise<SpritePixelResult[]> => requests.map(() => okResult(20, 20)),
      );
      const character = characterWithAnimations([
        { number: 0, frames, loopStart: 0 },
      ]);
      renderAnimationPlayer(root, character, sffBytes, {
        resolveSpritePixels,
        drawPixels: vi.fn(),
        drawOnion,
      });
      return { root, drawOnion, resolveSpritePixels };
    }

    const three = [
      frame({ group: 0, image: 0 }),
      frame({ group: 0, image: 1 }),
      frame({ group: 0, image: 0 }),
    ];

    it("is off to begin with: nothing beside the frame is decoded or drawn", async () => {
      const { root, drawOnion, resolveSpritePixels } = open(three);
      await vi.waitFor(() => expect(resolveSpritePixels).toHaveBeenCalled());
      expect(root.querySelector(".animation-player__onion")).not.toBeNull();
      expect(drawOnion).not.toHaveBeenCalled();
      expect(resolveSpritePixels).toHaveBeenCalledTimes(1);
    });

    it("draws the previous and the next frame once the switch is on, each on its own place of the box", async () => {
      const { root, drawOnion } = open(three);
      toggleSwitch(root, "animation-player__onion", true);
      // Step to the middle frame: both neighbours exist.
      root.querySelector<HTMLElement>(".animation-player__step")?.click();
      await vi.waitFor(() =>
        expect(drawOnion.mock.calls.at(-1)?.[1]).toHaveLength(2),
      );
      const [, layers] = drawOnion.mock.calls.at(-1) ?? [];
      expect(layers.map((layer: { side: string }) => layer.side)).toEqual([
        "previous",
        "next",
      ]);
      expect(layers[0].placement).toMatchObject({ width: 57, height: 103 });
    });

    it("has no previous frame before the first one, and no next after the last", async () => {
      const { root, drawOnion } = open(three);
      toggleSwitch(root, "animation-player__onion", true);
      await vi.waitFor(() => expect(drawOnion).toHaveBeenCalled());
      const [, layers] = drawOnion.mock.calls.at(-1) ?? [];
      expect(layers.map((layer: { side: string }) => layer.side)).toEqual([
        "next",
      ]);
    });
  });
});
