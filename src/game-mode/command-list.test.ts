import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SectionNavigation } from "../shell/navigation.ts";
import { MS_PER_TICK } from "../viewer/animation-player.ts";
import type { StateMark } from "../viewer/state-source.ts";
import type { SpritePixelResult } from "../wasm/bridge.ts";
import type {
  Animation,
  CharacterData,
  CommandFile,
  Controller,
  Frame,
  StateDef,
} from "../wasm/types.ts";
import {
  type CommandListOptions,
  renderCommandList,
  resolveStateAnimation,
} from "./command-list.ts";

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

function stateDef(overrides: Partial<StateDef> = {}): StateDef {
  return {
    number: 0,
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
    controllers: [],
    ...overrides,
  };
}

function characterWith(
  stateDefs: StateDef[],
  animations: Animation[] = [],
  extra: Partial<CharacterData> = {},
): CharacterData {
  return {
    name: "Test",
    animations,
    sprites: [],
    stateDefs,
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
    ...extra,
  };
}

const sheet = 1;

function okResult(width: number, height: number): SpritePixelResult {
  return {
    ok: true,
    pixels: new Uint8Array(width * height * 4),
    width,
    height,
  };
}

describe("resolveStateAnimation", () => {
  it("resolves a literal anim number to the matching animation", () => {
    const animations = [{ number: 200, frames: [frame()], loopStart: 0 }];
    const result = resolveStateAnimation(
      stateDef({ number: 5, anim: 200 }),
      animations,
    );
    expect(result).toBe(animations[0]);
  });

  it("defaults an unset anim (0) to the state's own number, per MUGEN/Ikemen convention", () => {
    const animations = [{ number: 42, frames: [frame()], loopStart: 0 }];
    const result = resolveStateAnimation(
      stateDef({ number: 42, anim: 0 }),
      animations,
    );
    expect(result).toBe(animations[0]);
  });

  it("returns null when the resolved anim number matches no loaded animation", () => {
    const animations = [{ number: 1, frames: [frame()], loopStart: 0 }];
    const result = resolveStateAnimation(
      stateDef({ number: 5, anim: 999 }),
      animations,
    );
    expect(result).toBeNull();
  });

  it('returns null when "anim" is an unevaluated trigger expression, even if the literal field happens to match a loaded animation', () => {
    const animations = [{ number: 0, frames: [frame()], loopStart: 0 }];
    const result = resolveStateAnimation(
      stateDef({
        number: 5,
        anim: 0,
        headerExprs: { anim: "IfElse(Life < 500, 200, 201)" },
      }),
      animations,
    );
    expect(result).toBeNull();
  });
});

describe("renderCommandList", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders nothing when no character is loaded", () => {
    const root = document.createElement("div");
    renderCommandList(root, null, null);
    expect(root.children).toHaveLength(0);
  });

  it("renders nothing when sheet is missing", () => {
    const root = document.createElement("div");
    renderCommandList(root, characterWith([]), null);
    expect(root.children).toHaveLength(0);
  });

  it("shows an explicit empty state for a character with no commands and no states", () => {
    const root = document.createElement("div");
    renderCommandList(root, characterWith([]), sheet);
    expect(root.textContent).toContain("No commands or states found.");
  });

  it("lists every state number as its own button, sorted", () => {
    const root = document.createElement("div");
    const character = characterWith([
      stateDef({ number: 200 }),
      stateDef({ number: 5 }),
      stateDef({ number: 100 }),
    ]);
    renderCommandList(root, character, sheet);

    const buttons = Array.from(
      root.querySelectorAll<HTMLElement>(".command-list__trigger"),
    );
    expect(buttons.map((b) => b.textContent)).toEqual([
      "State 5no animation",
      "State 100no animation",
      "State 200no animation",
    ]);
  });

  it("opens with a section header and offers each state as a wuik-list-row", () => {
    const root = document.createElement("div");
    renderCommandList(root, characterWith([stateDef({ number: 5 })]), sheet);

    const header = root.querySelector("wuik-section-header");
    expect(header?.getAttribute("heading")).toBe("Commands");
    expect(header?.hasAttribute("description")).toBe(false);
    expect(
      header?.querySelector('wuik-help-hint[slot="help"]')?.textContent,
    ).toBe(
      "Each command of the character's command file, with its input, its time and buffer and the state and animation it leads to. Click one to see it play.",
    );
    expect(
      root.querySelector(".command-list__trigger")?.tagName.toLowerCase(),
    ).toBe("wuik-list-row");
  });

  it("shows the playing frame in a wuik-viewport stage", () => {
    const root = document.createElement("div");
    renderCommandList(root, characterWith([stateDef({ number: 5 })]), sheet);
    expect(
      root.querySelector(".command-list__stage")?.tagName.toLowerCase(),
    ).toBe("wuik-viewport");
  });

  it("marks only states with no resolvable animation with a visible hint", () => {
    const root = document.createElement("div");
    const character = characterWith(
      [
        stateDef({ number: 200, anim: 200 }),
        stateDef({ number: 5, anim: 999 }),
      ],
      [{ number: 200, frames: [frame()], loopStart: 0 }],
    );
    renderCommandList(root, character, sheet);

    const hints = root.querySelectorAll(".command-list__hint");
    expect(hints).toHaveLength(1);
    expect(hints[0].closest(".command-list__trigger")?.textContent).toBe(
      "State 5no animation",
    );
  });

  it("does not play anything until a button is clicked", () => {
    const root = document.createElement("div");
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWith(
      [stateDef({ number: 0, anim: 0 })],
      [{ number: 0, frames: [frame()], loopStart: 0 }],
    );
    renderCommandList(root, character, sheet, { resolveSpritePixels });

    expect(resolveSpritePixels).not.toHaveBeenCalled();
    expect(root.textContent).toContain(
      "Select a command or a state to see it play.",
    );
  });

  it("clicking a state with a resolvable animation decodes and draws that animation's first frame immediately", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(57, 103)],
    );
    const character = characterWith(
      [stateDef({ number: 3, anim: 7 })],
      [
        {
          number: 7,
          frames: [
            frame({ group: 1, image: 2 }),
            frame({ group: 1, image: 3 }),
          ],
          loopStart: 0,
        },
      ],
    );
    renderCommandList(root, character, sheet, {
      resolveSpritePixels,
      drawPixels,
    });

    root.querySelector<HTMLElement>(".command-list__trigger")?.click();

    await vi.advanceTimersByTimeAsync(0);
    expect(drawPixels).toHaveBeenCalledTimes(1);
    expect(resolveSpritePixels).toHaveBeenCalledWith(sheet, [[1, 2]], null);
    expect(root.textContent).toContain("Now playing: State 3 — Animation 7");
    const button = root.querySelector<HTMLElement>(".command-list__trigger");
    expect(button?.hasAttribute("selected")).toBe(true);
  });

  it("draws every frame of the state's animation on one box and fits the viewport once (item 031)", async () => {
    // 20x20 sprite, axis (10,10); frame 2 offset (6,4) and flipped H: its rectangle
    // is left 6-10 = -4 .. 16, top 4-10 = -6 .. 14; frame 1: -10..10, -10..10.
    // Union with the origin: left -10, right 16, top -10, bottom 14 -> 26 x 24, origin (10, 10).
    // Frame 2's rectangle sits at (6, 4) in the box.
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const character = {
      ...characterWith(
        [stateDef({ number: 3, anim: 7 })],
        [
          {
            number: 7,
            frames: [
              frame({ group: 1, image: 2, time: 1 }),
              frame({ group: 1, image: 2, time: 1, x: 6, y: 4, flip: "H" }),
            ],
            loopStart: 0,
          },
        ],
      ),
      sprites: [
        {
          index: 1,
          sprites: [
            {
              group: 1,
              image: 2,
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
    renderCommandList(root, character, sheet, {
      resolveSpritePixels: vi.fn(
        async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
      ),
      drawPixels,
    });
    const resetToFit = vi.fn();
    Object.assign(root.querySelector(".command-list__stage") as HTMLElement, {
      resetToFit,
    });

    root.querySelector<HTMLElement>(".command-list__trigger")?.click();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(MS_PER_TICK);

    expect(drawPixels).toHaveBeenCalledTimes(2);
    const [first, second] = drawPixels.mock.calls.map((call) => call[4]);
    expect(first.box).toMatchObject({
      width: 42,
      height: 40,
      originX: 18,
      originY: 18,
    });
    expect(second.placement).toEqual({
      x: 14,
      y: 12,
      width: 20,
      height: 20,
      flipH: true,
      flipV: false,
    });
    expect(resetToFit).toHaveBeenCalledTimes(1);
  });

  it("keeps the frame on screen, with no Loading text, while the next frame decodes", async () => {
    const root = document.createElement("div");
    const resolveSpritePixels = vi
      .fn<() => Promise<SpritePixelResult[]>>()
      .mockResolvedValueOnce([okResult(20, 20)])
      .mockImplementation(() => new Promise(() => {}));
    renderCommandList(
      root,
      characterWith(
        [stateDef({ number: 3, anim: 7 })],
        [
          {
            number: 7,
            frames: [frame({ time: 1 }), frame({ time: 1, image: 1 })],
            loopStart: 0,
          },
        ],
      ),
      sheet,
      { resolveSpritePixels, drawPixels: vi.fn() },
    );

    root.querySelector<HTMLElement>(".command-list__trigger")?.click();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(MS_PER_TICK);

    expect(resolveSpritePixels).toHaveBeenCalledTimes(2);
    expect(
      root.querySelector<HTMLElement>(".command-list__canvas")?.hidden,
    ).toBe(false);
    expect(root.querySelector(".command-list__status")?.textContent).toBe("");
  });

  it("clicking a state with no resolvable animation shows a clear status with no decode attempt, no Loading flash", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWith([stateDef({ number: 9, anim: 500 })], []);
    renderCommandList(root, character, sheet, {
      resolveSpritePixels,
      drawPixels,
    });

    root.querySelector<HTMLElement>(".command-list__trigger")?.click();
    await vi.advanceTimersByTimeAsync(0);

    expect(resolveSpritePixels).not.toHaveBeenCalled();
    expect(drawPixels).not.toHaveBeenCalled();
    expect(root.textContent).toContain("State 9 selected — no animation");
    // The state does name an animation (500): the status says which, and that the .air lacks it.
    expect(root.textContent).toContain(
      "State 9 plays animation 500, which the .air does not define.",
    );
    expect(root.textContent).not.toContain(
      "No animation associated with this state.",
    );
    const canvas = root.querySelector<HTMLCanvasElement>(
      ".command-list__canvas",
    );
    expect(canvas?.hidden).toBe(true);
    const status = root.querySelector(".command-list__status");
    expect(status?.className).toContain("command-list__status--unavailable");
  });

  it("treats an unevaluated anim trigger expression the same as an unresolvable state", async () => {
    const root = document.createElement("div");
    const character = characterWith(
      [
        stateDef({
          number: 12,
          anim: 0,
          headerExprs: { anim: "IfElse(Life < 500, 200, 201)" },
        }),
      ],
      [{ number: 12, frames: [frame()], loopStart: 0 }], // would match by number if not for the expression
    );
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    renderCommandList(root, character, sheet, { resolveSpritePixels });

    root.querySelector<HTMLElement>(".command-list__trigger")?.click();
    await vi.advanceTimersByTimeAsync(0);

    expect(resolveSpritePixels).not.toHaveBeenCalled();
    expect(root.textContent).toContain(
      "No animation associated with this state.",
    );
  });

  it("cleanly replaces a playing state when a different button is clicked, no stale frames", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWith(
      [stateDef({ number: 0, anim: 0 }), stateDef({ number: 1, anim: 1 })],
      [
        {
          number: 0,
          frames: [frame({ time: 3 }), frame({ time: 3 })],
          loopStart: 0,
        },
        // A long hold so it does not naturally loop again within this
        // test's own assertion window — isolating the assertion to "the
        // first state's own timer chain is dead".
        { number: 1, frames: [frame({ time: 1000 })], loopStart: 0 },
      ],
    );
    renderCommandList(root, character, sheet, {
      resolveSpritePixels,
      drawPixels,
    });

    const [firstButton, secondButton] = Array.from(
      root.querySelectorAll<HTMLElement>(".command-list__trigger"),
    );
    firstButton.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(drawPixels).toHaveBeenCalledTimes(1);

    secondButton.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(drawPixels).toHaveBeenCalledTimes(2);

    expect(root.textContent).toContain("Now playing: State 1 — Animation 1");
    expect(firstButton.hasAttribute("selected")).toBe(false);
    expect(secondButton.hasAttribute("selected")).toBe(true);

    await vi.advanceTimersByTimeAsync(50 * MS_PER_TICK);
    expect(drawPixels).toHaveBeenCalledTimes(2);
  });

  it("switching from a playing state to an unresolvable one stops playback and clears the stage", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWith(
      [stateDef({ number: 0, anim: 0 }), stateDef({ number: 1, anim: 999 })],
      [
        {
          number: 0,
          frames: [frame({ time: 3 }), frame({ time: 3 })],
          loopStart: 0,
        },
      ],
    );
    renderCommandList(root, character, sheet, {
      resolveSpritePixels,
      drawPixels,
    });

    const [firstButton, secondButton] = Array.from(
      root.querySelectorAll<HTMLElement>(".command-list__trigger"),
    );
    firstButton.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(drawPixels).toHaveBeenCalledTimes(1);

    secondButton.click();
    await vi.advanceTimersByTimeAsync(0);

    expect(root.textContent).toContain("State 1 selected — no animation");
    expect(firstButton.hasAttribute("selected")).toBe(false);
    const canvas = root.querySelector<HTMLCanvasElement>(
      ".command-list__canvas",
    );
    expect(canvas?.hidden).toBe(true);

    // The old state's own timer chain must not still be scheduled.
    await vi.advanceTimersByTimeAsync(50 * MS_PER_TICK);
    expect(drawPixels).toHaveBeenCalledTimes(1);
  });

  it("clicking the currently playing state's own button again stops it, freezing the last frame", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWith(
      [stateDef({ number: 7, anim: 7 })],
      [
        {
          number: 7,
          frames: [frame({ time: 3 }), frame({ time: 3 })],
          loopStart: 0,
        },
      ],
    );
    renderCommandList(root, character, sheet, {
      resolveSpritePixels,
      drawPixels,
    });

    const button = root.querySelector<HTMLElement>(".command-list__trigger");
    button?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(drawPixels).toHaveBeenCalledTimes(1);

    button?.click(); // toggle off
    expect(button?.hasAttribute("selected")).toBe(false);
    expect(root.textContent).toContain("State 7 (stopped)");

    await vi.advanceTimersByTimeAsync(50 * MS_PER_TICK);
    expect(drawPixels).toHaveBeenCalledTimes(1);
  });

  it("clicking the currently selected unresolvable state's own button again clears the selection back to idle", async () => {
    const root = document.createElement("div");
    const character = characterWith([stateDef({ number: 9, anim: 500 })], []);
    renderCommandList(root, character, sheet);

    const button = root.querySelector<HTMLElement>(".command-list__trigger");
    button?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(root.textContent).toContain("State 9 selected — no animation");

    button?.click(); // toggle off
    expect(button?.hasAttribute("selected")).toBe(false);
    expect(root.textContent).toContain(
      "Select a command or a state to see it play.",
    );
    expect(root.textContent).not.toContain(
      "No animation associated with this state.",
    );
  });

  it("renders a blank frame as empty with a distinct status, no decode attempted", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWith(
      [stateDef({ number: 0, anim: 0 })],
      [{ number: 0, frames: [frame({ group: -1, image: -1 })], loopStart: 0 }],
    );
    renderCommandList(root, character, sheet, {
      resolveSpritePixels,
      drawPixels,
    });

    root.querySelector<HTMLElement>(".command-list__trigger")?.click();
    await Promise.resolve();

    expect(resolveSpritePixels).not.toHaveBeenCalled();
    expect(drawPixels).not.toHaveBeenCalled();
    expect(root.textContent).toContain("Blank frame");
  });

  it("shows a clear error status instead of a broken image on decode failure", async () => {
    const root = document.createElement("div");
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [
        { ok: false, error: "unsupported pixel format" },
      ],
    );
    const character = characterWith(
      [stateDef({ number: 0, anim: 0 })],
      [{ number: 0, frames: [frame()], loopStart: 0 }],
    );
    renderCommandList(root, character, sheet, {
      resolveSpritePixels,
      drawPixels: vi.fn(),
    });

    root.querySelector<HTMLElement>(".command-list__trigger")?.click();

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
    const character = characterWith(
      [stateDef({ number: 0, anim: 0 })],
      [{ number: 0, frames: [frame()], loopStart: 0 }],
    );
    renderCommandList(root, character, sheet, {
      resolveSpritePixels,
      drawPixels: vi.fn(),
    });

    root.querySelector<HTMLElement>(".command-list__trigger")?.click();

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
      const character = characterWith(
        [stateDef({ number: 4, anim: 4 })],
        [
          {
            number: 4,
            frames: [frame({ time: 3 }), frame({ time: 3 })],
            loopStart: 0,
          },
        ],
      );
      const handle = renderCommandList(root, character, sheet, {
        resolveSpritePixels,
        drawPixels,
      });
      const button = root.querySelector<HTMLElement>(".command-list__trigger");
      button?.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(drawPixels).toHaveBeenCalledTimes(1);

      handle.pause();

      expect(button?.hasAttribute("selected")).toBe(false);
      expect(root.textContent).toContain("State 4 (stopped)");

      await vi.advanceTimersByTimeAsync(50 * MS_PER_TICK);
      expect(drawPixels).toHaveBeenCalledTimes(1);
    });

    it("is a no-op when nothing is selected", () => {
      const root = document.createElement("div");
      const character = characterWith([stateDef({ number: 0, anim: 0 })], []);
      const handle = renderCommandList(root, character, sheet);
      expect(() => handle.pause()).not.toThrow();
      expect(root.textContent).toContain(
        "Select a command or a state to see it play.",
      );
    });

    it("is a no-op (noop handle) when nothing is loaded", () => {
      const root = document.createElement("div");
      const handle = renderCommandList(root, null, null);
      expect(() => handle.pause()).not.toThrow();
    });
  });

  it("replaces all previous content and state when called again with a different character", () => {
    const root = document.createElement("div");
    renderCommandList(
      root,
      characterWith(
        [stateDef({ number: 0, anim: 0 })],
        [{ number: 0, frames: [frame()], loopStart: 0 }],
      ),
      sheet,
    );
    renderCommandList(root, null, null);
    expect(root.children).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Item 025: the section lists the character's commands
// ---------------------------------------------------------------------------

function changeState(value: string, command: string): Controller {
  return {
    type: "ChangeState",
    triggers: [`command = "${command}"`, "ctrl"],
    parameters: { value },
  };
}

function commandFile(
  commands: CommandFile["commands"],
  controllers: Controller[] = [],
  defaults = { time: 15, bufferTime: 1 },
): CommandFile {
  return {
    remap: {},
    defaults,
    commands,
    states: [stateDef({ number: -1, controllers })],
  };
}

/** A character with a Triple Palm (two inputs), a fireball, holds and a computer-only command. */
function fighter(): CharacterData {
  return characterWith(
    [
      stateDef({ number: 1000, anim: 1000 }),
      stateDef({ number: 3000, anim: 3000 }),
      stateDef({ number: 3010, anim: 999 }),
    ],
    [
      {
        number: 1000,
        frames: [frame({ group: 4, image: 5 })],
        loopStart: 0,
      },
      {
        number: 3000,
        frames: [frame({ group: 7, image: 8 })],
        loopStart: 0,
      },
    ],
    {
      commandFile: "fighter.cmd",
      commands: commandFile(
        [
          {
            name: "TripleKFPalm",
            input: "~D, DF, F, D, DF, F, x",
            time: 20,
            bufferTime: 0,
          },
          { name: "QCF_x", input: "~D, DF, F, x", time: 0, bufferTime: 0 },
          {
            name: "TripleKFPalm",
            input: "~D, DF, F, D, DF, F, y",
            time: 20,
            bufferTime: 0,
          },
          { name: "Jab", input: "x+y", time: 0, bufferTime: 0 },
          { name: "holdfwd", input: "/$F", time: 1, bufferTime: 1 },
          { name: "recovery", input: "x+y+z", time: 1, bufferTime: 1 },
          { name: "amadrop", input: "", time: 1, bufferTime: 1 },
        ],
        [
          changeState("3000", "TripleKFPalm"),
          changeState("3010", "TripleKFPalm"),
          changeState("1000", "QCF_x"),
        ],
      ),
    },
  );
}

function moveRows(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(".command-list__move"));
}

function groupToggle(root: HTMLElement, text: string): HTMLElement {
  const toggle = Array.from(
    root.querySelectorAll<HTMLElement>(".command-list__group-toggle"),
  ).find((candidate) => candidate.textContent?.includes(text));
  if (toggle === undefined) throw new Error(`no group ${text}`);
  return toggle;
}

function isShown(element: HTMLElement): boolean {
  return element.closest("[hidden]") === null;
}

function searchFor(root: HTMLElement, value: string): void {
  root
    .querySelector(".command-list__search")
    ?.dispatchEvent(
      new CustomEvent("wuik-input", { detail: { value }, bubbles: true }),
    );
}

describe("renderCommandList: the commands", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("lists the commands that share a name as one move, with its first input drawn and how many it has", () => {
    const root = document.createElement("div");
    renderCommandList(root, fighter(), sheet);
    const palm = moveRows(root).find((row) =>
      row.textContent?.includes("TripleKFPalm"),
    );
    expect(
      moveRows(root).filter((row) => row.textContent?.includes("TripleKFPalm")),
    ).toHaveLength(1);
    expect(palm?.querySelectorAll(".command-input__key")).toHaveLength(7);
    expect(palm?.textContent).toContain("2 inputs");
  });

  it("says on a row the states it leads to, when the data says", () => {
    const root = document.createElement("div");
    renderCommandList(root, fighter(), sheet);
    const fireball = moveRows(root).find((row) =>
      row.textContent?.includes("QCF_x"),
    );
    expect(fireball?.textContent).toContain("State 1000");
    const noState = moveRows(root).find((row) =>
      row.textContent?.includes("Jab"),
    );
    expect(noState?.textContent).not.toContain("State");
  });

  it("puts the moves in an open group, the engine's commands and the computer's apart in folded ones", () => {
    const root = document.createElement("div");
    renderCommandList(root, fighter(), sheet);
    const names = (group: string): string[] =>
      moveRows(root)
        .filter((row) => row.dataset.group === group)
        .map((row) => row.dataset.name ?? "");
    expect(names("move")).toEqual(["TripleKFPalm", "QCF_x", "Jab"]);
    expect(names("internal")).toEqual(["holdfwd", "recovery"]);
    expect(names("computer")).toEqual(["amadrop"]);
    expect(isShown(moveRows(root)[0] as HTMLElement)).toBe(true);
    const internal = moveRows(root).find(
      (row) => row.dataset.group === "internal",
    );
    expect(isShown(internal as HTMLElement)).toBe(false);
    groupToggle(root, "Common to every character").click();
    expect(isShown(internal as HTMLElement)).toBe(true);
  });

  it("shows nothing selected until a move is clicked", () => {
    const root = document.createElement("div");
    renderCommandList(root, fighter(), sheet);
    const detail = root.querySelector<HTMLElement>(".command-list__detail");
    expect(detail?.hidden).toBe(true);
  });

  it("shows each input of a clicked move drawn and as written, with its time and buffer", () => {
    const root = document.createElement("div");
    renderCommandList(root, fighter(), sheet);
    moveRows(root)[0]?.click();

    const detail = root.querySelector<HTMLElement>(".command-list__detail");
    expect(detail?.hidden).toBe(false);
    expect(
      detail?.querySelector(".command-list__detail-name")?.textContent,
    ).toBe("TripleKFPalm");
    const variants = Array.from(
      detail?.querySelectorAll(".command-list__variant") ?? [],
    );
    expect(variants).toHaveLength(2);
    expect(
      variants[0]?.querySelector(".command-list__written")?.textContent,
    ).toBe("~D, DF, F, D, DF, F, x");
    expect(
      variants[1]?.querySelector(".command-list__written")?.textContent,
    ).toBe("~D, DF, F, D, DF, F, y");
    expect(variants[0]?.textContent).toContain("Time 20 ticks");
    expect(variants[0]?.textContent).toContain("buffer 1 tick");
    expect(variants[0]?.querySelectorAll(".command-input__key")).toHaveLength(
      7,
    );
  });

  it("plays the animation of the first state the move leads to that has one", async () => {
    const root = document.createElement("div");
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const drawPixels = vi.fn();
    renderCommandList(root, fighter(), sheet, {
      resolveSpritePixels,
      drawPixels,
    });
    moveRows(root)[0]?.click();
    await vi.advanceTimersByTimeAsync(0);

    expect(resolveSpritePixels).toHaveBeenCalledWith(sheet, [[7, 8]], null);
    expect(root.textContent).toContain(
      "Now playing: State 3000 — Animation 3000",
    );
    expect(moveRows(root)[0]?.hasAttribute("selected")).toBe(true);
  });

  it("offers the other states a move leads to, and plays one when it is chosen", async () => {
    const root = document.createElement("div");
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    renderCommandList(root, fighter(), sheet, {
      resolveSpritePixels,
      drawPixels: vi.fn(),
    });
    moveRows(root)[0]?.click();
    await vi.advanceTimersByTimeAsync(0);
    const chips = Array.from(
      root.querySelectorAll<HTMLElement>(".command-list__leads-state"),
    );
    expect(chips.map((chip) => chip.textContent)).toEqual([
      "State 3000",
      "State 3010 (no animation)",
    ]);
    chips[0]?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(root.textContent).toContain("Now playing: State 3000");
    resolveSpritePixels.mockClear();
    const second = chips[1];
    second?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(resolveSpritePixels).not.toHaveBeenCalled();
    expect(root.textContent).toContain("State 3010 selected — no animation");
  });

  it("says so, without decoding anything, when a move leads to no state", async () => {
    const root = document.createElement("div");
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    renderCommandList(root, fighter(), sheet, { resolveSpritePixels });
    const row = moveRows(root).find((r) => r.dataset.name === "Jab");
    row?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(resolveSpritePixels).not.toHaveBeenCalled();
    expect(root.querySelector(".command-list__status")?.textContent).toBe(
      "The data names no state this command leads to.",
    );
    expect(row?.hasAttribute("selected")).toBe(true);
    expect(
      root.querySelector<HTMLElement>(".command-list__detail")?.hidden,
    ).toBe(false);
    expect(root.querySelector(".command-list__now-playing")?.textContent).toBe(
      "",
    );
  });

  it("stops a playing move on a second click, as a state does", async () => {
    const root = document.createElement("div");
    renderCommandList(root, fighter(), sheet, {
      resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
      drawPixels: vi.fn(),
    });
    moveRows(root)[0]?.click();
    await vi.advanceTimersByTimeAsync(0);
    moveRows(root)[0]?.click();
    expect(moveRows(root)[0]?.hasAttribute("selected")).toBe(false);
    expect(root.textContent).toContain("State 3000 (stopped)");
  });

  it("clicking a state row after a move puts the state's own detail in place of the move's", async () => {
    const root = document.createElement("div");
    renderCommandList(root, fighter(), sheet, {
      resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
      drawPixels: vi.fn(),
    });
    moveRows(root)[0]?.click();
    groupToggle(root, "All states").click();
    root.querySelector<HTMLElement>(".command-list__trigger")?.click();
    const detail = root.querySelector<HTMLElement>(".command-list__detail");
    expect(detail?.querySelector("h3")?.textContent).toMatch(/^State \d+$/);
    expect(detail?.querySelector(".command-list__variants")).toBeNull();
    expect(moveRows(root)[0]?.hasAttribute("selected")).toBe(false);
  });

  it("makes the rows of All states when the group is first opened, not before, and says how many it holds", () => {
    const root = document.createElement("div");
    renderCommandList(root, fighter(), sheet);
    const toggle = groupToggle(root, "All states");
    const count = toggle.querySelector(".command-list__group-count");
    expect(root.querySelectorAll(".command-list__trigger")).toHaveLength(0);
    const states = fighter().stateDefs.length;
    expect(count?.textContent).toBe(`(${states})`);
    toggle.click();
    expect(root.querySelectorAll(".command-list__trigger")).toHaveLength(
      states,
    );
    toggle.click();
    toggle.click();
    expect(root.querySelectorAll(".command-list__trigger")).toHaveLength(
      states,
    );
  });

  it("makes them too when a search looks at the states, or a link asks for one", () => {
    const root = document.createElement("div");
    const handle = renderCommandList(root, fighter(), sheet);
    expect(handle.showState(fighter().stateDefs[0]?.number ?? 0)).toBe(true);
    expect(
      root.querySelectorAll(".command-list__trigger").length,
    ).toBeGreaterThan(0);

    const other = document.createElement("div");
    renderCommandList(other, fighter(), sheet);
    searchFor(other, "state");
    expect(
      other.querySelectorAll(".command-list__trigger").length,
    ).toBeGreaterThan(0);
  });

  it("finds moves by name, by the motion's usual name or digits, and by state", () => {
    const root = document.createElement("div");
    renderCommandList(root, fighter(), sheet);
    const shown = (): string[] =>
      moveRows(root)
        .filter(isShown)
        .map((row) => row.dataset.name ?? "");

    searchFor(root, "triple");
    expect(shown()).toEqual(["TripleKFPalm"]);
    searchFor(root, "QCF");
    expect(shown()).toEqual(["TripleKFPalm", "QCF_x"]);
    searchFor(root, "236");
    expect(shown()).toEqual(["TripleKFPalm", "QCF_x"]);
    searchFor(root, "state 1000");
    expect(shown()).toEqual(["QCF_x"]);
    searchFor(root, "zzz");
    expect(shown()).toEqual([]);
    expect(
      root.querySelector<HTMLElement>(".command-list__empty-search")?.hidden,
    ).toBe(false);
    searchFor(root, "");
    expect(shown()).toEqual(["TripleKFPalm", "QCF_x", "Jab"]);
  });

  it("opens the folded groups that have a match while searching", () => {
    const root = document.createElement("div");
    renderCommandList(root, fighter(), sheet);
    searchFor(root, "recov");
    const recovery = moveRows(root).find(
      (row) => row.dataset.name === "recovery",
    );
    expect(isShown(recovery as HTMLElement)).toBe(true);
    const moveGroup = groupToggle(root, "Moves");
    expect(isShown(moveGroup)).toBe(false);
  });

  it("finds a state row by its number too", () => {
    const root = document.createElement("div");
    renderCommandList(root, fighter(), sheet);
    searchFor(root, "3010");
    const states = Array.from(
      root.querySelectorAll<HTMLElement>(".command-list__trigger"),
    ).filter(isShown);
    expect(states.map((row) => row.textContent)).toEqual([
      "State 3010no animation",
    ]);
  });

  it("explains the signs of an input in a legend", () => {
    const root = document.createElement("div");
    renderCommandList(root, fighter(), sheet);
    const legend = root.querySelector(".command-list__legend");
    expect(legend?.textContent).toContain("Facing right");
    for (const sign of ["~", "/", "$", ">", "+", ","]) {
      expect(legend?.textContent).toContain(sign);
    }
  });

  it("says when a character has no command file, and still lists its states", () => {
    const root = document.createElement("div");
    renderCommandList(root, characterWith([stateDef({ number: 5 })]), sheet);
    expect(root.querySelector(".command-list__notice")?.textContent).toBe(
      "This character has no command file.",
    );
    const notice = root.querySelector(".command-list__notice");
    expect(notice?.tagName).toBe("WUIK-EMPTY-STATE");
    expect(notice?.getAttribute("heading")).toBe("No commands to show");
    expect(root.querySelectorAll(".command-list__trigger")).toHaveLength(1);
    expect(moveRows(root)).toHaveLength(0);
    expect(
      root.querySelector<HTMLElement>(".command-list__legend")?.hidden,
    ).toBe(true);
  });

  it("says when the command file the .def names gave no command", () => {
    const root = document.createElement("div");
    renderCommandList(
      root,
      characterWith([stateDef({ number: 5 })], [], { commandFile: "ryu.cmd" }),
      sheet,
    );
    expect(root.querySelector(".command-list__notice")?.textContent).toBe(
      "No command found in ryu.cmd: the file is not in the folder, or has none.",
    );
  });

  it("says why when the command file could not be read", () => {
    const root = document.createElement("div");
    renderCommandList(
      root,
      characterWith([stateDef({ number: 5 })], [], {
        commandFile: "ryu.cmd",
        commandError: "line 4: bad",
      }),
      sheet,
    );
    expect(root.querySelector(".command-list__notice")?.textContent).toBe(
      "The command file ryu.cmd could not be read: line 4: bad",
    );
  });

  it("shows a remapped button note when the file remaps a button", () => {
    const root = document.createElement("div");
    const character = fighter();
    character.commands.remap = { a: "a", x: "y" };
    renderCommandList(root, character, sheet);
    expect(root.querySelector(".command-list__remap")?.textContent).toBe(
      "The file remaps buttons: x is read as y.",
    );
  });

  it("shows no remap note when the buttons keep their own meaning", () => {
    const root = document.createElement("div");
    const character = fighter();
    character.commands.remap = { a: "a", b: "b" };
    renderCommandList(root, character, sheet);
    expect(
      root.querySelector<HTMLElement>(".command-list__remap")?.hidden,
    ).toBe(true);
  });
  it("offers a state the files read do not define, and says so, with nothing to play", async () => {
    const root = document.createElement("div");
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const character = characterWith([], [], {
      commandFile: "x.cmd",
      commands: commandFile(
        [{ name: "Far", input: "a", time: 0, bufferTime: 0 }],
        [changeState("4000", "Far")],
      ),
    });
    renderCommandList(root, character, sheet, { resolveSpritePixels });
    moveRows(root)[0]?.click();
    await vi.advanceTimersByTimeAsync(0);
    const chip = root.querySelector(".command-list__leads-state");
    expect(chip?.textContent).toBe("State 4000 (not in the files read)");
    expect(resolveSpritePixels).not.toHaveBeenCalled();
    expect(root.textContent).toContain("State 4000 selected — no animation");
  });
  describe("the sounds a state plays", () => {
    function playSnd(value: string): Controller {
      return { type: "PlaySnd", triggers: [], parameters: { value } };
    }

    function withSounds(): CharacterData {
      return characterWith(
        [
          stateDef({
            number: 200,
            anim: 200,
            controllers: [playSnd("5, 0"), playSnd("F1, 2")],
          }),
          stateDef({ number: 210, anim: 200 }),
        ],
        [{ number: 200, frames: [frame()], loopStart: 0 }],
        {
          commandFile: "x.cmd",
          commands: commandFile(
            [{ name: "Jab", input: "a", time: 0, bufferTime: 0 }],
            [changeState("200", "Jab")],
          ),
        },
      );
    }

    it("shows on a state's row the sounds it plays, the engine's common ones told apart", () => {
      const root = document.createElement("div");
      renderCommandList(root, withSounds(), sheet);
      groupToggle(root, "All states").click();
      const rows = Array.from(
        root.querySelectorAll<HTMLElement>(".command-list__trigger"),
      );
      expect(rows[0]?.textContent).toContain("Sounds 5, 0; common 1, 2");
      expect(rows[1]?.textContent).not.toContain("Sounds");
    });

    it("names, for a move, the sounds of the states it leads to", () => {
      const root = document.createElement("div");
      renderCommandList(root, withSounds(), sheet);
      const line = root.querySelector<HTMLElement>(".command-list__sounds");
      expect(line?.hidden).toBe(true);
      moveRows(root)[0]?.click();
      expect(line?.hidden).toBe(false);
      expect(line?.textContent).toBe("Sounds: 5, 0; common 1, 2");
    });

    it("names, for a state chosen from the list, its sounds, and hides the line for one that plays none", () => {
      const root = document.createElement("div");
      renderCommandList(root, withSounds(), sheet);
      groupToggle(root, "All states").click();
      const rows = Array.from(
        root.querySelectorAll<HTMLElement>(".command-list__trigger"),
      );
      const line = root.querySelector<HTMLElement>(".command-list__sounds");
      rows[0]?.click();
      expect(line?.textContent).toBe("Sounds: 5, 0; common 1, 2");
      rows[1]?.click();
      expect(line?.hidden).toBe(true);
    });
  });
  describe("links to the other sections", () => {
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

    function withSounds(): CharacterData {
      return characterWith(
        [
          stateDef({
            number: 200,
            anim: 200,
            controllers: [
              { type: "PlaySnd", triggers: [], parameters: { value: "5, 0" } },
              { type: "PlaySnd", triggers: [], parameters: { value: "F1, 2" } },
            ],
          }),
        ],
        [{ number: 200, frames: [frame()], loopStart: 0 }],
      );
    }

    it("makes a sound of the character a link to the Sounds section, and leaves a common sound as text", () => {
      const root = document.createElement("div");
      const { nav, opened } = navigation();
      renderCommandList(root, withSounds(), sheet, { navigation: nav });
      root.querySelector<HTMLElement>(".command-list__trigger")?.click();
      const line = root.querySelector(".command-list__sounds");
      expect(line?.textContent).toBe("Sounds: 5, 0; common 1, 2");
      const links = line?.querySelectorAll("a") ?? [];
      expect(links).toHaveLength(1);
      expect(links[0]?.getAttribute("href")).toBe("#sounds/5,0");
      links[0]?.click();
      expect(opened).toEqual([
        [{ section: "sounds", group: 5, sample: 0 }, "commands:sound:5,0"],
      ]);
    });

    it("leaves a sound as text while the Sounds section does not hold it", () => {
      const root = document.createElement("div");
      const { nav } = navigation(
        (target) => (target as { section: string }).section !== "sounds",
      );
      renderCommandList(root, withSounds(), sheet, { navigation: nav });
      root.querySelector<HTMLElement>(".command-list__trigger")?.click();
      expect(root.querySelector(".command-list__sounds a")).toBeNull();
      expect(root.querySelector(".command-list__sounds")?.textContent).toBe(
        "Sounds: 5, 0; common 1, 2",
      );
    });

    it("turns the sounds into links when the Sounds section tells it its sounds are listed", () => {
      const root = document.createElement("div");
      let listed = false;
      let notify: () => void = () => undefined;
      const nav: SectionNavigation = {
        canOpen: (target) => listed || target.section !== "sounds",
        open: () => undefined,
        onChange: (listener) => {
          notify = listener;
          return () => undefined;
        },
      };
      renderCommandList(root, withSounds(), sheet, { navigation: nav });
      root.querySelector<HTMLElement>(".command-list__trigger")?.click();
      expect(root.querySelector(".command-list__sounds a")).toBeNull();
      listed = true;
      notify();
      expect(root.querySelector(".command-list__sounds a")).not.toBeNull();
    });

    it("makes the animation being played a link to the Animation section", () => {
      const root = document.createElement("div");
      const { nav, opened } = navigation();
      renderCommandList(root, withSounds(), sheet, {
        navigation: nav,
        resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
        drawPixels: vi.fn(),
      });
      root.querySelector<HTMLElement>(".command-list__trigger")?.click();
      const playing = root.querySelector(".command-list__now-playing");
      expect(playing?.textContent).toBe(
        "Now playing: State 200 \u2014 Animation 200",
      );
      playing?.querySelector("a")?.click();
      expect(opened).toEqual([
        [{ section: "animation", number: 200 }, "commands:animation"],
      ]);
    });

    it("is told a state to show: its group opens, it is chosen and plays", () => {
      const root = document.createElement("div");
      const handle = renderCommandList(root, withSounds(), sheet, {
        navigation: navigation().nav,
        resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
        drawPixels: vi.fn(),
      });
      expect(handle.hasState(200)).toBe(true);
      expect(handle.hasState(7)).toBe(false);
      expect(handle.showState(200)).toBe(true);
      const row = root.querySelector(".command-list__trigger");
      expect(row?.hasAttribute("selected")).toBe(true);
      expect(row?.closest("[hidden]")).toBeNull();
      expect(
        root.querySelector(".command-list__now-playing")?.textContent,
      ).toContain("State 200");
      expect(handle.showState(7)).toBe(false);
    });

    it("keeps a state playing when it is shown again, instead of stopping it as a second click would", () => {
      const root = document.createElement("div");
      const handle = renderCommandList(root, withSounds(), sheet, {
        navigation: navigation().nav,
        resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
        drawPixels: vi.fn(),
      });
      handle.showState(200);
      handle.showState(200);
      expect(
        root.querySelector(".command-list__trigger")?.hasAttribute("selected"),
      ).toBe(true);
    });

    it("clears a search that hides the state shown", () => {
      const root = document.createElement("div");
      const handle = renderCommandList(root, withSounds(), sheet, {
        navigation: navigation().nav,
        resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
        drawPixels: vi.fn(),
      });
      searchFor(root, "zzz");
      handle.showState(200);
      expect(
        root.querySelector(".command-list__trigger")?.closest("[hidden]"),
      ).toBeNull();
    });
  });
  it("draws the frames it decodes next with the palette it was given", async () => {
    const resolveSpritePixels = vi.fn(
      async (
        _sheet: number,
        _requests: readonly (readonly [number, number])[],
        _override: Uint8Array | null,
      ): Promise<SpritePixelResult[]> => [okResult(20, 20)],
    );
    const root = document.createElement("div");
    const handle = renderCommandList(
      root,
      characterWith(
        [stateDef({ number: 200, anim: 200 })],
        [{ number: 200, frames: [frame()], loopStart: 0 }],
      ),
      sheet,
      { resolveSpritePixels },
    );
    const palette = new Uint8Array(768).fill(3);
    handle.setPaletteOverride(palette);

    handle.showState(200);
    await vi.advanceTimersByTimeAsync(0);

    expect(resolveSpritePixels.mock.calls[0]?.[2]).toBe(palette);
  });

  it("plays a 3D character's state with its model, in the palette slot it was given", async () => {
    const renderModelFrame = vi.fn().mockResolvedValue(undefined);
    const resolveSpritePixels = vi.fn();
    const character = characterWith(
      [stateDef({ number: 200, anim: 200 })],
      [
        {
          number: 200,
          frames: [
            frame({ group: -1, image: -1, pose: { clip: "idle", tick: 3 } }),
          ],
          loopStart: 0,
        },
      ],
    );
    character.model3d = {
      bytes: new Uint8Array([1]),
      info: {
        clips: [],
        variants: ["pal1", "pal2"],
        character: { scale: 1, groundOrigin: [0, 0, 0], rootBone: "r" },
      },
    };
    const root = document.createElement("div");
    const handle = renderCommandList(root, character, sheet, {
      renderModelFrame,
      measureModelExtent: vi
        .fn()
        .mockResolvedValue({ left: -30, top: -170, right: 40, bottom: 0 }),
      resolveSpritePixels,
    });
    handle.setPaletteSlot(2);

    handle.showState(200);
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

  describe("playing the sounds of a state with its animation", () => {
    function cnsSound(value: string, trigger: string): Controller {
      return {
        type: "PlaySnd",
        triggers: [trigger],
        triggerNumbers: [1],
        parameters: { value },
      };
    }

    function withCues(): CharacterData {
      return characterWith(
        [
          stateDef({
            number: 200,
            anim: 200,
            controllers: [
              cnsSound("5, 0", "AnimElem = 2"),
              cnsSound("5, 1", "Time = 6"),
              cnsSound("5, 2", "MoveHit"),
            ],
          }),
        ],
        [
          {
            number: 200,
            frames: [frame({ time: 3 }), frame({ time: 3 })],
            loopStart: 0,
          },
        ],
      );
    }

    function render(
      effects: { play: (g: number, s: number) => void } | undefined,
    ) {
      const root = document.createElement("div");
      renderCommandList(root, withCues(), sheet, {
        soundEffects: effects,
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

    it("has the switch only when the character's sounds can be played", () => {
      expect(
        render(undefined)
          .querySelector(".sounds-switch")
          ?.hasAttribute("hidden"),
      ).toBe(true);
      expect(
        render({ play: vi.fn() })
          .querySelector(".sounds-switch")
          ?.hasAttribute("hidden"),
      ).toBe(false);
    });

    it("plays nothing while the switch is off, which is how it starts", async () => {
      const play = vi.fn();
      const root = render({ play });
      root.querySelector<HTMLElement>(".command-list__trigger")?.click();
      await vi.advanceTimersByTimeAsync(1000);
      expect(play).not.toHaveBeenCalled();
    });

    it("plays a sound at its frame, each time the frame comes back round, and one at its tick", async () => {
      const play = vi.fn();
      const root = render({ play });
      switchOn(root);
      root.querySelector<HTMLElement>(".command-list__trigger")?.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(play).not.toHaveBeenCalled();
      // Frame 2 comes after 3 ticks, and the time cue at 6 ticks.
      await vi.advanceTimersByTimeAsync(3 * MS_PER_TICK + 1);
      expect(play).toHaveBeenCalledWith(5, 0);
      await vi.advanceTimersByTimeAsync(3 * MS_PER_TICK);
      expect(play).toHaveBeenCalledWith(5, 1);
      // The loop goes round: frame 2 again, 6 ticks on.
      await vi.advanceTimersByTimeAsync(3 * MS_PER_TICK);
      expect(play.mock.calls.filter((call) => call[1] === 0)).toHaveLength(2);
      expect(play.mock.calls.filter((call) => call[1] === 1)).toHaveLength(1);
    });

    it("says once that a sound depends on a condition", () => {
      const root = render({ play: vi.fn() });
      switchOn(root);
      root.querySelector<HTMLElement>(".command-list__trigger")?.click();
      expect(root.querySelector(".sounds-switch__note")?.textContent).toBe(
        "1 sound depends on a condition or an expression, and is not played.",
      );
      expect(root.querySelectorAll(".sounds-switch__note")).toHaveLength(1);
    });

    it("stops the sounds to come when the playback is stopped", async () => {
      const play = vi.fn();
      const root = render({ play });
      switchOn(root);
      const row = root.querySelector<HTMLElement>(".command-list__trigger");
      row?.click();
      row?.click();
      await vi.advanceTimersByTimeAsync(2000);
      expect(play).not.toHaveBeenCalled();
    });
  });
  describe("renderCommandList: what a creator checks beside a move", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const attack = [{ left: 5, top: -50, right: 40, bottom: -40 }];

    function striker(): CharacterData {
      const character = characterWith(
        [
          stateDef({
            number: 1000,
            anim: 1000,
            controllers: [
              {
                type: "HitDef",
                triggers: ["animelem = 2"],
                parameters: {
                  damage: "23, 3",
                  hitflag: "MAF",
                  guardflag: "MA",
                },
              },
            ],
          }),
          stateDef({ number: 1100, anim: 1100 }),
        ],
        [
          {
            number: 1000,
            loopStart: 0,
            frames: [
              frame({ time: 3 }),
              frame({ time: 4, clsn1: attack }),
              frame({ time: 5 }),
            ],
          },
          { number: 1100, loopStart: 0, frames: [frame({ time: 3 })] },
        ],
        {
          commandFile: "striker.cmd",
          commands: commandFile(
            [
              { name: "QCF_x", input: "~D, DF, F, x", time: 0, bufferTime: 0 },
              { name: "Stand", input: "/D", time: 0, bufferTime: 0 },
            ],
            [changeState("1000", "QCF_x"), changeState("1100", "Stand")],
          ),
        },
      );
      character.sprites = [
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
      ];
      return character;
    }

    function open(character = striker()) {
      const root = document.createElement("div");
      const drawClsnOverlay = vi.fn();
      renderCommandList(root, character, sheet, {
        resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
        drawPixels: vi.fn(),
        drawClsnOverlay,
      });
      return { root, drawClsnOverlay };
    }

    function select(root: HTMLElement, name: string): void {
      root
        .querySelector<HTMLElement>(`.command-list__move[data-name="${name}"]`)
        ?.click();
    }

    it("says under the move's name its timing, computed from the boxes, and its damage and flags, read from the HitDef", async () => {
      const { root } = open();
      select(root, "QCF_x");
      await vi.advanceTimersByTimeAsync(0);
      expect(root.querySelector(".command-list__move-data")?.textContent).toBe(
        "Startup 3 · Active 4 · Recovery 5 ticks (12 in all) — Damage 23 (3 on guard) · Hits MAF · Guard MA",
      );
    });

    it("says a move with no attack box has none, and a state with no attack has none", async () => {
      const { root } = open();
      select(root, "Stand");
      await vi.advanceTimersByTimeAsync(0);
      expect(root.querySelector(".command-list__move-data")?.textContent).toBe(
        "No attack box in its animation — no attack in this state (HitDef, Projectile, TargetLifeAdd)",
      );
    });

    it("draws the hit boxes over the move once the switch is on", async () => {
      const { root, drawClsnOverlay } = open();
      select(root, "QCF_x");
      await vi.advanceTimersByTimeAsync(0);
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
      await vi.advanceTimersByTimeAsync(3 * MS_PER_TICK + 1);
      expect(drawClsnOverlay).toHaveBeenCalled();
      expect(drawClsnOverlay.mock.calls.at(-1)?.[1]).toEqual(attack);
    });

    it("steps through the frames of the move once it is stopped", async () => {
      const { root } = open();
      const step = () =>
        root.querySelector<HTMLElement>(".stage-controls__step");
      const counter = () =>
        root.querySelector(".stage-controls__frame")?.textContent;
      select(root, "QCF_x");
      await vi.advanceTimersByTimeAsync(0);
      expect(step()?.hasAttribute("disabled")).toBe(true);
      expect(counter()).toBe("Frame 1 / 3");
      select(root, "QCF_x"); // a second click stops it
      expect(step()?.hasAttribute("disabled")).toBe(false);
      step()?.click();
      expect(counter()).toBe("Frame 2 / 3");
    });
    describe("see the source of a state", () => {
      function open(
        showStateSource?: (states: number[], mark?: StateMark) => void,
      ) {
        const root = document.createElement("div");
        renderCommandList(root, striker(), sheet, {
          resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
          drawPixels: vi.fn(),
          showStateSource,
        });
        return root;
      }

      it("offers the source of the states a move leads to, and of the state that plays", async () => {
        const show = vi.fn();
        const root = open(show);
        select(root, "QCF_x");
        await vi.advanceTimersByTimeAsync(0);
        root
          .querySelector<HTMLElement>(
            ".command-list__detail .command-list__source",
          )
          ?.click();
        expect(show).toHaveBeenLastCalledWith([1000], {
          kind: "attack",
          type: "HitDef",
          index: 0,
        });

        const now = root.querySelector<HTMLElement>(
          ".command-list__source--now",
        );
        expect(now?.hidden).toBe(false);
        now?.click();
        expect(show).toHaveBeenLastCalledWith([1000], {
          kind: "attack",
          type: "HitDef",
          index: 0,
        });
      });

      it("has no such button when the shell offers no way to show it, and none before a state is shown", () => {
        const root = open(undefined);
        expect(
          root
            .querySelector(".command-list__source--now")
            ?.hasAttribute("hidden"),
        ).toBe(true);
        select(root, "QCF_x");
        expect(
          root.querySelector(".command-list__detail .command-list__source"),
        ).toBeNull();
      });
    });
  });

  describe("why a move does no damage, and what it can be cancelled into", () => {
    function cns(
      type: string,
      triggers: [number, string][],
      parameters: Record<string, string>,
    ): Controller {
      return {
        type,
        triggers: triggers.map(([, line]) => line),
        triggerNumbers: triggers.map(([number]) => number),
        parameters,
      };
    }

    const FROM_200: [number, string][] = [
      [0, 'command = "QCF_x"'],
      [1, "stateno = 200"],
      [1, "movecontact"],
    ];

    /** A jab that can be cancelled into a super with no attack of its own, whose next state hits. */
    function hero(): CharacterData {
      const attack = { moveType: "A" as const };
      const hits = [
        cns("HitDef", [[1, "AnimElem = 1"]], { damage: "10" }),
        cns("HitDef", [[1, "AnimElem = 9"]], { damage: "20+var(3)" }),
      ];
      const goesOn = [
        cns("ChangeState", [[1, "AnimTime = 0"]], { value: "3001" }),
        cns("Helper", [[1, "Time = 0"]], { stateno: "3500" }),
      ];
      const box = [{ left: 0, top: -9, right: 9, bottom: 0 }];
      return characterWith(
        [
          stateDef({ number: 200, anim: 200, controllers: hits, ...attack }),
          stateDef({
            number: 3000,
            anim: 3000,
            controllers: goesOn,
            ...attack,
          }),
          stateDef({
            number: 3001,
            anim: 3000,
            controllers: [
              cns("HitDef", [[1, "Time = 0"]], { damage: "150, 9" }),
            ],
            ...attack,
          }),
          stateDef({ number: 3500, anim: 3000 }),
        ],
        [
          { number: 200, frames: [frame({ clsn1: box })], loopStart: 0 },
          { number: 3000, frames: [frame({ clsn1: box })], loopStart: 0 },
        ],
        {
          commandFile: "hero.cmd",
          commands: {
            ...commandFile([
              { name: "QCF_x", input: "~D, DF, F, x", time: 0, bufferTime: 0 },
              { name: "x", input: "x", time: 0, bufferTime: 0 },
              { name: "taunt", input: "s", time: 0, bufferTime: 0 },
              { name: "odd", input: "a", time: 0, bufferTime: 0 },
            ]),
            states: [
              stateDef({
                number: -1,
                controllers: [
                  cns("ChangeState", FROM_200, { value: "3000" }),
                  cns("VarSet", [[1, 'command = "x"']], { "var(4)": "1" }),
                  cns("ChangeState", [[1, "var(4)"]], { value: "200" }),
                  cns("PlaySnd", [[1, 'command = "odd"']], { value: "1,0" }),
                ],
              }),
            ],
          },
          states: [{ number: -1, parts: [{ file: "hero.cmd" }] }],
        },
      );
    }

    function detailOf(name: string, options: CommandListOptions = {}) {
      const root = document.createElement("div");
      renderCommandList(root, hero(), sheet, {
        resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
        drawPixels: vi.fn(),
        ...options,
      });
      root
        .querySelector<HTMLElement>(`.command-list__move[data-name="${name}"]`)
        ?.click();
      return root;
    }

    function texts(root: HTMLElement, selector: string): (string | null)[] {
      return [...root.querySelectorAll(selector)].map((el) => el.textContent);
    }

    it("says where a state with no attack goes, with what is there", () => {
      const root = detailOf("QCF_x");

      expect(texts(root, ".command-list__path")).toEqual([
        "Changes to State 3001 (Damage 150 (9 on guard))",
        "Makes a helper in State 3500 (no attack)",
        "The files name no attack it can be cancelled into.",
      ]);
    });

    it("gives the attacks of a state apart, says the one that never comes and opens each in the source", () => {
      const show = vi.fn();
      const root = detailOf("x", { showStateSource: show });

      expect(texts(root, ".command-list__attack-text")).toEqual([
        "Damage 10 · Hits MAF (default) · Guard none (default)",
        "Damage 20+var(3) · Depends on var(3) · Hits MAF (default) · Guard none (default)",
      ]);
      expect(texts(root, ".command-list__attack-when")).toEqual([
        "AnimElem = 1",
        "AnimElem = 9",
      ]);
      expect(texts(root, ".command-list__never")).toEqual([
        "This hit never comes: it waits for “AnimElem = 9”, and animation 200 has 1 element.",
      ]);
      root
        .querySelectorAll<HTMLElement>(".command-list__source--attack")[1]
        ?.click();
      expect(show).toHaveBeenCalledWith([200], {
        kind: "attack",
        type: "HitDef",
        index: 1,
      });
    });

    it("says by which variable a command reaches its state, and which attacks it can be cancelled into, with their commands", () => {
      const root = detailOf("x");

      expect(texts(root, ".command-list__path")).toEqual([
        "By way of var(4), which state -1 sets when the command is done",
      ]);
      expect(texts(root, ".command-list__cancels")).toEqual([
        "Can be cancelled into: 1Once it touches, hit or guarded: State 3000 (QCF_x)",
      ]);
      const from = detailOf("QCF_x");
      expect(texts(from, ".command-list__cancels")).toEqual([
        "Attacks that can be cancelled into it: 1Once it touches, hit or guarded: State 200 (x)",
      ]);
    });

    it("says a command no state asks for, and one that is read for something else", () => {
      expect(texts(detailOf("taunt"), ".command-list__leads")).toEqual([
        "No state of the files read asks for this command.",
      ]);
      expect(texts(detailOf("odd"), ".command-list__leads")).toEqual([
        "Read in State -1, which the viewer cannot follow to a state.",
      ]);
    });

    it("says a state its text computes beside those it names", () => {
      const character = hero();
      character.commands.states[0]?.controllers.push(
        cns("ChangeState", [[1, 'command = "QCF_x"']], {
          value: "3000 + var(7)",
        }),
      );
      const root = document.createElement("div");
      renderCommandList(root, character, sheet, {
        resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
        drawPixels: vi.fn(),
      });
      root
        .querySelector<HTMLElement>('.command-list__move[data-name="QCF_x"]')
        ?.click();

      expect(texts(root, ".command-list__leads-label")).toEqual([
        "Leads to",
        "Leads to a state its text computes: 3000 + var(7)",
      ]);
    });

    it("says the same of a state chosen in the list of states", () => {
      const root = document.createElement("div");
      const handle = renderCommandList(root, hero(), sheet, {
        resolveSpritePixels: vi.fn(async () => [okResult(20, 20)]),
        drawPixels: vi.fn(),
      });

      handle.showState(3000);

      expect(
        root.querySelector(".command-list__detail-name")?.textContent,
      ).toBe("State 3000");
      expect(texts(root, ".command-list__path")[0]).toContain("State 3001");
    });
  });

  it("says where the state is chosen when a move leads to none the viewer can read: the files of the negative states", () => {
    const character = characterWith(
      [stateDef({ number: 200, anim: 200 })],
      [{ number: 200, frames: [frame()], loopStart: 0 }],
      {
        commandFile: "hero.cmd",
        commands: {
          ...commandFile([
            { name: "Special", input: "~D, F, x", time: 0, bufferTime: 0 },
          ]),
          states: [],
        },
        states: [
          {
            number: -1,
            parts: [{ file: "scripts\\hero-command.zss" }],
          },
          { number: 200, parts: [{ file: "hero.cns" }] },
        ],
      },
    );
    const root = document.createElement("div");
    renderCommandList(root, character, sheet);
    root
      .querySelector<HTMLElement>('.command-list__move[data-name="Special"]')
      ?.click();
    expect(root.querySelector(".command-list__leads")?.textContent).toBe(
      "Its state is chosen in hero-command.zss, which the viewer does not follow.",
    );
  });

  it("keeps saying a move leads to no state when no file of the character chooses states", () => {
    const character = characterWith([], [], {
      commandFile: "hero.cmd",
      commands: {
        ...commandFile([
          { name: "Special", input: "~D, F, x", time: 0, bufferTime: 0 },
        ]),
        states: [],
      },
      states: [],
    });
    const root = document.createElement("div");
    renderCommandList(root, character, sheet);
    root
      .querySelector<HTMLElement>('.command-list__move[data-name="Special"]')
      ?.click();
    expect(root.querySelector(".command-list__leads")?.textContent).toBe(
      "Leads to no state in the data.",
    );
  });
});
