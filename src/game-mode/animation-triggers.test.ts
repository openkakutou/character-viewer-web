import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MS_PER_TICK } from "../viewer/animation-player.ts";
import type { SpritePixelResult } from "../wasm/bridge.ts";
import type { Animation, CharacterData, Frame } from "../wasm/types.ts";
import { renderAnimationTriggers } from "./animation-triggers.ts";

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
    sprites: [],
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

describe("renderAnimationTriggers", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders nothing when no character is loaded", () => {
    const root = document.createElement("div");
    renderAnimationTriggers(root, null, null);
    expect(root.children).toHaveLength(0);
  });

  it("renders nothing when sffBytes is missing", () => {
    const root = document.createElement("div");
    renderAnimationTriggers(root, characterWithAnimations([]), null);
    expect(root.children).toHaveLength(0);
  });

  it("shows an explicit empty state for a character with no animations", () => {
    const root = document.createElement("div");
    renderAnimationTriggers(root, characterWithAnimations([]), sffBytes);
    expect(root.textContent).toContain("No animations");
  });

  it("lists every animation number as its own button, sorted", () => {
    const root = document.createElement("div");
    const character = characterWithAnimations([
      { number: 200, frames: [frame()], loopStart: 0 },
      { number: 5, frames: [frame()], loopStart: 0 },
      { number: 100, frames: [frame()], loopStart: 0 },
    ]);
    renderAnimationTriggers(root, character, sffBytes);

    const buttons = Array.from(
      root.querySelectorAll<HTMLElement>(".animation-triggers__trigger"),
    );
    expect(buttons.map((b) => b.textContent)).toEqual([
      "Animation 5",
      "Animation 100",
      "Animation 200",
    ]);
  });

  it("opens with a section header and offers each animation as a wuik-list-row", () => {
    const root = document.createElement("div");
    renderAnimationTriggers(
      root,
      characterWithAnimations([{ number: 5, frames: [frame()], loopStart: 0 }]),
      sffBytes,
    );

    const header = root.querySelector("wuik-section-header");
    expect(header?.getAttribute("heading")).toBe("In-game preview");
    expect(header?.hasAttribute("description")).toBe(false);
    expect(
      header?.querySelector('wuik-help-hint[slot="help"]')?.textContent,
    ).toBe("Click an animation to play it in a loop, click it again to stop.");
    expect(
      root.querySelector(".animation-triggers__trigger")?.tagName.toLowerCase(),
    ).toBe("wuik-list-row");
  });

  it("shows the playing frame in a wuik-viewport stage", () => {
    const root = document.createElement("div");
    renderAnimationTriggers(
      root,
      characterWithAnimations([{ number: 5, frames: [frame()], loopStart: 0 }]),
      sffBytes,
    );
    expect(
      root.querySelector(".animation-triggers__stage")?.tagName.toLowerCase(),
    ).toBe("wuik-viewport");
  });

  it("puts the button list in its own independently scrollable container", () => {
    const root = document.createElement("div");
    const animations = Array.from({ length: 50 }, (_, i) => ({
      number: i,
      frames: [frame()],
      loopStart: 0,
    }));
    renderAnimationTriggers(
      root,
      characterWithAnimations(animations),
      sffBytes,
    );

    const list = root.querySelector(".animation-triggers__list");
    expect(list).not.toBeNull();
    expect(list?.children).toHaveLength(50);
  });

  it("does not play anything until a button is clicked", () => {
    const root = document.createElement("div");
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWithAnimations([
      { number: 0, frames: [frame()], loopStart: 0 },
    ]);
    renderAnimationTriggers(root, character, sffBytes, { resolveSpritePixels });

    expect(resolveSpritePixels).not.toHaveBeenCalled();
    expect(root.textContent).toContain("No animation selected");
  });

  it("clicking a button decodes and draws that animation's first frame immediately", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(57, 103)],
    );
    const character = characterWithAnimations([
      {
        number: 3,
        frames: [frame({ group: 1, image: 2 }), frame({ group: 1, image: 3 })],
        loopStart: 0,
      },
    ]);
    renderAnimationTriggers(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });

    root.querySelector<HTMLElement>(".animation-triggers__trigger")?.click();

    await vi.advanceTimersByTimeAsync(0);
    expect(drawPixels).toHaveBeenCalledTimes(1);
    expect(resolveSpritePixels).toHaveBeenCalledWith(
      sffBytes,
      [[1, 2]],
      null,
      undefined,
    );
    expect(root.textContent).toContain("Now playing: Animation 3");
    const button = root.querySelector<HTMLElement>(
      ".animation-triggers__trigger",
    );
    expect(button?.hasAttribute("selected")).toBe(true);
  });

  it("draws every frame of the animation on one box and fits the viewport once, so the character keeps one scale (item 031)", async () => {
    // Sprite (1,2): 57x103, axis (25,99), frame offset (0,0): left -25, top -99, right 32, bottom 4.
    // Sprite (1,3): 20x20, axis (10,10), frame offset (30,-60): left 20, top -70, right 40, bottom -50.
    // Union with the room kept for the axis mark (-4..5 around the origin): 65 x 104, origin (25, 99);
    // the second rectangle sits at (45, 29).
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (
        _sff: Uint8Array,
        requests: readonly (readonly [number, number])[],
      ): Promise<SpritePixelResult[]> =>
        requests.map(([, image]) =>
          image === 2 ? okResult(57, 103) : okResult(20, 20),
        ),
    );
    const character = {
      ...characterWithAnimations([
        {
          number: 3,
          frames: [
            frame({ group: 1, image: 2, time: 1 }),
            frame({ group: 1, image: 3, time: 1, x: 30, y: -60 }),
          ],
          loopStart: 0,
        },
      ]),
      sprites: [
        {
          index: 1,
          sprites: [
            {
              group: 1,
              image: 2,
              width: 57,
              height: 103,
              axisX: 25,
              axisY: 99,
              palette: 0,
            },
            {
              group: 1,
              image: 3,
              width: 20,
              height: 20,
              axisX: 10,
              axisY: 10,
              palette: 0,
            },
          ],
        },
      ],
    };
    renderAnimationTriggers(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });
    const resetToFit = vi.fn();
    Object.assign(
      root.querySelector(".animation-triggers__stage") as HTMLElement,
      { resetToFit },
    );

    root.querySelector<HTMLElement>(".animation-triggers__trigger")?.click();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(MS_PER_TICK);

    expect(drawPixels).toHaveBeenCalledTimes(2);
    const [first, second] = drawPixels.mock.calls.map((call) => call[4]);
    expect(first.box).toMatchObject({
      width: 81,
      height: 120,
      originX: 33,
      originY: 107,
    });
    expect(second.box).toBe(first.box);
    expect(second.placement).toMatchObject({ x: 53, y: 37 });
    expect(resetToFit).toHaveBeenCalledTimes(1);
  });

  it("keeps the frame on screen, with no Loading text, while the next frame decodes", async () => {
    const root = document.createElement("div");
    const resolveSpritePixels = vi
      .fn<() => Promise<SpritePixelResult[]>>()
      .mockResolvedValueOnce([okResult(20, 20)])
      .mockImplementation(() => new Promise(() => {}));
    renderAnimationTriggers(
      root,
      characterWithAnimations([
        {
          number: 3,
          frames: [frame({ time: 1 }), frame({ time: 1, image: 1 })],
          loopStart: 0,
        },
      ]),
      sffBytes,
      { resolveSpritePixels, drawPixels: vi.fn() },
    );

    root.querySelector<HTMLElement>(".animation-triggers__trigger")?.click();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(MS_PER_TICK);

    expect(resolveSpritePixels).toHaveBeenCalledTimes(2);
    expect(
      root.querySelector<HTMLElement>(".animation-triggers__canvas")?.hidden,
    ).toBe(false);
    expect(root.querySelector(".animation-triggers__status")?.textContent).toBe(
      "",
    );
  });

  it("loops the triggered animation continuously without a manual loop toggle", async () => {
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
        loopStart: 0,
      },
    ]);
    renderAnimationTriggers(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });

    root.querySelector<HTMLElement>(".animation-triggers__trigger")?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(drawPixels).toHaveBeenCalledTimes(1);

    // Frame 1 -> frame 2 -> wraps back to frame 1 -> frame 2 again, with no
    // Loop checkbox anywhere to have enabled this.
    await vi.advanceTimersByTimeAsync(MS_PER_TICK);
    await vi.advanceTimersByTimeAsync(MS_PER_TICK);
    await vi.advanceTimersByTimeAsync(MS_PER_TICK);
    expect(root.querySelector(".animation-triggers__loop")).toBeNull();
    expect(drawPixels.mock.calls.length).toBeGreaterThanOrEqual(4);
  });

  it("cleanly replaces a playing animation when a different button is clicked, no stale frames", async () => {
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
      // A long hold on the second animation so it does not naturally loop
      // again within this test's own assertion window below — isolating
      // the assertion to "the first animation's own timer chain is dead",
      // not "did the still-legitimately-looping second one redraw".
      { number: 1, frames: [frame({ time: 1000 })], loopStart: 0 },
    ]);
    renderAnimationTriggers(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });

    const [firstButton, secondButton] = Array.from(
      root.querySelectorAll<HTMLElement>(".animation-triggers__trigger"),
    );
    firstButton.click();
    // Flushes the pending decode microtask without advancing fake time —
    // vi.waitFor's own internal fake-timer advancement would otherwise let
    // the just-started continuous loop tick ahead non-deterministically.
    await vi.advanceTimersByTimeAsync(0);
    expect(drawPixels).toHaveBeenCalledTimes(1);

    secondButton.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(drawPixels).toHaveBeenCalledTimes(2);

    expect(root.textContent).toContain("Now playing: Animation 1");
    expect(firstButton.hasAttribute("selected")).toBe(false);
    expect(secondButton.hasAttribute("selected")).toBe(true);

    // The old animation's own timer chain must not still be scheduled —
    // advancing time must not draw a further, stale frame from it.
    await vi.advanceTimersByTimeAsync(50 * MS_PER_TICK);
    expect(drawPixels).toHaveBeenCalledTimes(2);
  });

  it("clicking the currently playing animation's own button again stops it, freezing the last frame", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWithAnimations([
      {
        number: 7,
        frames: [frame({ time: 3 }), frame({ time: 3 })],
        loopStart: 0,
      },
    ]);
    renderAnimationTriggers(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });

    const button = root.querySelector<HTMLElement>(
      ".animation-triggers__trigger",
    );
    button?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(drawPixels).toHaveBeenCalledTimes(1);

    button?.click(); // toggle off
    expect(button?.hasAttribute("selected")).toBe(false);
    expect(root.textContent).toContain("Animation 7 (stopped)");

    // No further frame advance once stopped, even well past every frame's hold.
    await vi.advanceTimersByTimeAsync(50 * MS_PER_TICK);
    expect(drawPixels).toHaveBeenCalledTimes(1);
  });

  it("renders a blank frame as empty with a distinct status, no decode attempted", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWithAnimations([
      { number: 0, frames: [frame({ group: -1, image: -1 })], loopStart: 0 },
    ]);
    renderAnimationTriggers(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });

    root.querySelector<HTMLElement>(".animation-triggers__trigger")?.click();
    await Promise.resolve();

    expect(resolveSpritePixels).not.toHaveBeenCalled();
    expect(drawPixels).not.toHaveBeenCalled();
    expect(root.textContent).toContain("Blank frame");
    const canvas = root.querySelector<HTMLCanvasElement>(
      ".animation-triggers__canvas",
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
    renderAnimationTriggers(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels: vi.fn(),
    });

    root.querySelector<HTMLElement>(".animation-triggers__trigger")?.click();

    await vi.waitFor(() => {
      expect(root.textContent).toContain("unsupported pixel format");
    });
  });

  it("degrades to a clear error status when the decode promise itself rejects", async () => {
    const root = document.createElement("div");
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => {
        throw new Error("bridge unavailable");
      },
    );
    const character = characterWithAnimations([
      { number: 0, frames: [frame()], loopStart: 0 },
    ]);
    renderAnimationTriggers(root, character, sffBytes, {
      resolveSpritePixels,
      drawPixels: vi.fn(),
    });

    root.querySelector<HTMLElement>(".animation-triggers__trigger")?.click();

    await vi.waitFor(() => {
      expect(root.textContent).toContain("bridge unavailable");
    });
  });

  describe("pause() (workspace shell auto-pause when the section is hidden)", () => {
    it("stops an in-progress playback and clears the active button's pressed state", async () => {
      const root = document.createElement("div");
      const drawPixels = vi.fn();
      const resolveSpritePixels = vi.fn(
        async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
      );
      const character = characterWithAnimations([
        {
          number: 4,
          frames: [frame({ time: 3 }), frame({ time: 3 })],
          loopStart: 0,
        },
      ]);
      const handle = renderAnimationTriggers(root, character, sffBytes, {
        resolveSpritePixels,
        drawPixels,
      });
      const button = root.querySelector<HTMLElement>(
        ".animation-triggers__trigger",
      );
      button?.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(drawPixels).toHaveBeenCalledTimes(1);

      handle.pause();

      expect(button?.hasAttribute("selected")).toBe(false);
      expect(root.textContent).toContain("Animation 4 (stopped)");

      await vi.advanceTimersByTimeAsync(50 * MS_PER_TICK);
      expect(drawPixels).toHaveBeenCalledTimes(1);
    });

    it("is a no-op when nothing is playing", () => {
      const root = document.createElement("div");
      const character = characterWithAnimations([
        { number: 0, frames: [frame()], loopStart: 0 },
      ]);
      const handle = renderAnimationTriggers(root, character, sffBytes);
      expect(() => handle.pause()).not.toThrow();
      expect(root.textContent).toContain("No animation selected");
    });

    it("is a no-op (noop handle) when nothing is loaded", () => {
      const root = document.createElement("div");
      const handle = renderAnimationTriggers(root, null, null);
      expect(() => handle.pause()).not.toThrow();
    });
  });

  it("replaces all previous content and state when called again with a different character", () => {
    const root = document.createElement("div");
    renderAnimationTriggers(
      root,
      characterWithAnimations([{ number: 0, frames: [frame()], loopStart: 0 }]),
      sffBytes,
    );
    renderAnimationTriggers(root, null, null);
    expect(root.children).toHaveLength(0);
  });

  it("draws the frames it decodes next with the palette it was given", async () => {
    const root = document.createElement("div");
    const resolveSpritePixels = vi.fn(
      async (
        _sff: Uint8Array,
        _requests: readonly (readonly [number, number])[],
        _override: Uint8Array | null,
      ): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWithAnimations([
      { number: 0, frames: [frame()], loopStart: 0 },
    ]);
    const handle = renderAnimationTriggers(root, character, sffBytes, {
      resolveSpritePixels,
    });
    const palette = new Uint8Array(768).fill(3);
    handle.setPaletteOverride(palette);

    root.querySelector<HTMLElement>("wuik-list-row")?.click();
    await vi.advanceTimersByTimeAsync(0);

    expect(resolveSpritePixels.mock.calls[0]?.[2]).toBe(palette);
  });

  it("plays a 3D character's animation with its model, in the palette slot it was given", async () => {
    const root = document.createElement("div");
    const renderModelFrame = vi.fn().mockResolvedValue(undefined);
    const resolveSpritePixels = vi.fn();
    const character = characterWithAnimations([
      {
        number: 0,
        frames: [
          frame({ group: -1, image: -1, pose: { clip: "idle", tick: 3 } }),
        ],
        loopStart: 0,
      },
    ]);
    character.model3d = {
      bytes: new Uint8Array([1]),
      info: {
        clips: [],
        variants: ["pal1", "pal2"],
        character: { scale: 1, groundOrigin: [0, 0, 0], rootBone: "r" },
      },
    };
    const handle = renderAnimationTriggers(root, character, sffBytes, {
      renderModelFrame,
      measureModelExtent: vi
        .fn()
        .mockResolvedValue({ left: -30, top: -170, right: 40, bottom: 0 }),
      resolveSpritePixels,
    });
    handle.setPaletteSlot(2);

    root.querySelector<HTMLElement>("wuik-list-row")?.click();
    await vi.advanceTimersByTimeAsync(0);

    expect(renderModelFrame).toHaveBeenCalledTimes(1);
    expect(renderModelFrame.mock.calls[0]?.[2]).toEqual({
      clip: "idle",
      tick: 3,
      facing: 1,
      paletteSlot: 2,
      view: expect.objectContaining({
        left: -36,
        top: -176,
        width: 82,
        height: 182,
      }),
    });
    expect(resolveSpritePixels).not.toHaveBeenCalled();
  });
  describe("what a creator checks beside the animation", () => {
    function attackAnimation(): Animation {
      const attack = [{ left: 5, top: -50, right: 40, bottom: -40 }];
      return {
        number: 200,
        loopStart: 0,
        frames: [
          frame({ time: 3 }),
          frame({ time: 4, clsn1: attack }),
          frame({ time: 5 }),
        ],
      };
    }

    function render(overrides: Partial<CharacterData> = {}) {
      const root = document.createElement("div");
      const drawClsnOverlay = vi.fn();
      const character = {
        ...characterWithAnimations([attackAnimation()]),
        sprites: [
          {
            index: 0,
            sprites: [
              {
                group: 0,
                image: 0,
                width: 20,
                height: 20,
                axisX: 10,
                axisY: 10,
                palette: 0,
              },
            ],
          },
        ],
        ...overrides,
      };
      renderAnimationTriggers(root, character, sffBytes, {
        resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
        drawPixels: vi.fn(),
        drawClsnOverlay,
      });
      return { root, drawClsnOverlay };
    }

    function press(root: HTMLElement, className: string): void {
      root.querySelector<HTMLElement>(`.${className}`)?.click();
    }

    function switchOn(root: HTMLElement): void {
      const control = root.querySelector<HTMLElement & { checked?: boolean }>(
        ".stage-controls__collision",
      );
      if (control === null) throw new Error("no switch");
      control.checked = true;
      control.dispatchEvent(
        new CustomEvent("wuik-change", {
          detail: { checked: true },
          bubbles: true,
        }),
      );
    }

    it("draws the hit boxes over the frame once the switch is on, from the stage's fixed axis", async () => {
      const { root, drawClsnOverlay } = render();
      press(root, "animation-triggers__trigger");
      await vi.advanceTimersByTimeAsync(0);
      expect(drawClsnOverlay).not.toHaveBeenCalled();
      switchOn(root);
      await vi.advanceTimersByTimeAsync(0);
      // Only the second frame carries a box: show it.
      await vi.advanceTimersByTimeAsync(3 * MS_PER_TICK + 1);
      expect(drawClsnOverlay).toHaveBeenCalled();
      const [, clsn1] = drawClsnOverlay.mock.calls.at(-1) ?? [];
      expect(clsn1).toEqual([{ left: 5, top: -50, right: 40, bottom: -40 }]);
    });

    it("says how long the animation takes before, during and after its attack, from its boxes", async () => {
      const { root } = render();
      press(root, "animation-triggers__trigger");
      await vi.advanceTimersByTimeAsync(0);
      const line = root.querySelector(".animation-triggers__move-data");
      expect(line?.textContent).toBe(
        "Startup 3 · Active 4 · Recovery 5 ticks (12 in all) — no HitDef in this state",
      );
    });

    it("reads the damage and flags from the HitDef of the state that plays the animation", async () => {
      const { root } = render({
        stateDefs: [
          {
            number: 200,
            anim: 200,
            headerExprs: {},
            controllers: [
              {
                type: "HitDef",
                triggers: ["1"],
                parameters: { damage: "23", hitflag: "MAF", guardflag: "MA" },
              },
            ],
          },
        ] as never,
      });
      press(root, "animation-triggers__trigger");
      await vi.advanceTimersByTimeAsync(0);
      expect(
        root.querySelector(".animation-triggers__move-data")?.textContent,
      ).toBe(
        "Startup 3 · Active 4 · Recovery 5 ticks (12 in all) — Damage 23 · Hits MAF · Guard MA",
      );
    });

    it("steps a frame at a time once the animation is stopped, and not while it plays", async () => {
      const { root } = render();
      const step = () =>
        root.querySelector<HTMLElement>(".stage-controls__step");
      const counter = () =>
        root.querySelector(".stage-controls__frame")?.textContent;
      press(root, "animation-triggers__trigger");
      await vi.advanceTimersByTimeAsync(0);
      expect(step()?.hasAttribute("disabled")).toBe(true);
      expect(counter()).toBe("Frame 1 / 3");

      press(root, "animation-triggers__trigger"); // stops it
      expect(step()?.hasAttribute("disabled")).toBe(false);
      step()?.click();
      expect(counter()).toBe("Frame 2 / 3");
      step()?.click();
      step()?.click();
      expect(counter()).toBe("Frame 1 / 3"); // round again
    });
  });
});
