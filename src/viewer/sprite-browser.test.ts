import { afterEach, describe, expect, it, vi } from "vitest";
// Registers the `wuik-*` custom elements: a group row is a real
// `<wuik-list-row expandable>`, whose toggle lives in its shadow DOM.
import "@openkakutou/web-ui-kit";
import {
  resetPreferencesForTests,
  setBeginnerMode,
} from "../preferences/preferences.ts";
import type { SpritePixelResult } from "../wasm/bridge.ts";
import type { CharacterData } from "../wasm/types.ts";
import { renderSpriteBrowser } from "./sprite-browser.ts";

/** Clicks the real button inside a `<wuik-list-row>`'s shadow DOM, the way a user does. */
function clickGroupRow(root: HTMLElement, index: number): void {
  const row = root.querySelectorAll(".sprite-browser__group-toggle")[index];
  row.shadowRoot?.querySelector("button")?.click();
}

function characterWithSprites(): CharacterData {
  return {
    name: "Test",
    animations: [],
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
      {
        index: 1,
        sprites: [
          {
            group: 1,
            image: 0,
            width: 300,
            height: 400,
            axisX: 0,
            axisY: 0,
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("renderSpriteBrowser", () => {
  it("renders nothing when no character is loaded", () => {
    const root = document.createElement("div");
    renderSpriteBrowser(root, null, null);
    expect(root.children).toHaveLength(0);
  });

  describe("a 3D character", () => {
    const model3d = {
      bytes: new Uint8Array([1]),
      info: {
        clips: [
          { name: "a", duration: 1 },
          { name: "b", duration: 1 },
        ],
        variants: ["pal1", "pal2"],
        character: { scale: 1, groundOrigin: [0, 0, 0], rootBone: "r" },
      },
    } as unknown as CharacterData["model3d"];

    it("says what the sprite sheet is when there is none: the body is the model", () => {
      const root = document.createElement("div");
      renderSpriteBrowser(
        root,
        { ...characterWithSprites(), sprites: [], model: "hero.glb", model3d },
        sffBytes,
      );
      const note = root.querySelector(".sprite-browser__model-note");
      expect(note?.tagName).toBe("WUIK-EMPTY-STATE");
      expect(note?.getAttribute("heading")).toBe("No sprite sheet");
      expect(note?.textContent).toBe(
        "The body of this character is the 3D model hero.glb (2 animation clips, 2 palette variants). Its Animation section plays the model.",
      );
      expect(root.querySelector(".sprite-browser__empty")).toBeNull();
    });

    it("says the sprites it has are effects drawn beside the model", () => {
      const root = document.createElement("div");
      renderSpriteBrowser(
        root,
        { ...characterWithSprites(), model: "hero.glb", model3d },
        sffBytes,
      );
      expect(
        root.querySelector(".sprite-browser__model-note")?.textContent,
      ).toBe(
        "The body of this character is the 3D model hero.glb: these sprites are the effects drawn beside it.",
      );
      expect(root.querySelector(".sprite-browser__list")).not.toBeNull();
    });

    it("says the model could not be read, when it could not", () => {
      const root = document.createElement("div");
      renderSpriteBrowser(
        root,
        {
          ...characterWithSprites(),
          sprites: [],
          model: "hero.glb",
          model3dError: "The model hero.glb is not in the folder.",
        },
        sffBytes,
      );
      expect(
        root.querySelector(".sprite-browser__model-note")?.textContent,
      ).toBe("The model hero.glb is not in the folder.");
    });
  });

  it("shows an explicit empty state for a character with no sprites", () => {
    const root = document.createElement("div");
    const character: CharacterData = {
      name: "Empty",
      animations: [],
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
    renderSpriteBrowser(root, character, sffBytes);
    expect(root.textContent).toContain("No sprites");
  });

  it("lists sprite groups collapsed by default, with no per-sprite rows mounted yet", () => {
    const root = document.createElement("div");
    renderSpriteBrowser(root, characterWithSprites(), sffBytes);

    const groupButtons = root.querySelectorAll(".sprite-browser__group-toggle");
    expect(groupButtons).toHaveLength(2);
    const spriteButtons = root.querySelectorAll(".sprite-browser__sprite");
    expect(spriteButtons).toHaveLength(0);
  });

  it("builds each group row as an expandable wuik-list-row that reports its expanded state", () => {
    const root = document.createElement("div");
    renderSpriteBrowser(root, characterWithSprites(), sffBytes);

    const row = root.querySelectorAll(".sprite-browser__group-toggle")[0];
    expect(row.tagName.toLowerCase()).toBe("wuik-list-row");
    expect(row.hasAttribute("expandable")).toBe(true);
    expect(row.hasAttribute("expanded")).toBe(false);

    clickGroupRow(root, 0);
    expect(row.hasAttribute("expanded")).toBe(true);
    clickGroupRow(root, 0);
    expect(row.hasAttribute("expanded")).toBe(false);
    expect(
      root.querySelectorAll<HTMLElement>(".sprite-browser__sprites")[0].hidden,
    ).toBe(true);
  });

  it("puts the sprite count in a section header and invites the user to pick a sprite before anything is selected", () => {
    const root = document.createElement("div");
    renderSpriteBrowser(root, characterWithSprites(), sffBytes);

    const header = root.querySelector("wuik-section-header");
    expect(header?.getAttribute("heading")).toBe("Sprites (3)");
    expect(header?.hasAttribute("description")).toBe(false);
    expect(
      header?.querySelector('wuik-help-hint[slot="help"]')?.textContent,
    ).toBe("Browse every sprite of the .sff sheet, one group at a time.");
    expect(
      root.querySelector(".sprite-browser__preview-status")?.textContent,
    ).toBe("Select a sprite to preview it.");
  });

  it("expands a group's sprites only once its toggle is clicked", () => {
    const root = document.createElement("div");
    renderSpriteBrowser(root, characterWithSprites(), sffBytes);

    clickGroupRow(root, 0);

    const spriteButtons = root.querySelectorAll(".sprite-browser__sprite");
    expect(spriteButtons).toHaveLength(2);
    expect(spriteButtons[0].textContent).toContain("0");
    expect(spriteButtons[1].textContent).toContain("1");
  });

  it("wraps the preview canvas in a <wuik-viewport> element", () => {
    const root = document.createElement("div");
    renderSpriteBrowser(root, characterWithSprites(), sffBytes);

    const viewport = root.querySelector(".sprite-browser__viewport");
    expect(viewport?.tagName.toLowerCase()).toBe("wuik-viewport");
    expect(
      viewport?.querySelector("canvas.sprite-browser__canvas"),
    ).not.toBeNull();
  });

  it("hides the preview canvas until a sprite is selected", () => {
    const root = document.createElement("div");
    renderSpriteBrowser(root, characterWithSprites(), sffBytes);

    const canvas = root.querySelector<HTMLCanvasElement>(
      ".sprite-browser__canvas",
    );
    expect(canvas?.hidden).toBe(true);
  });

  it("resets the viewport to fit once the selected sprite's pixels are drawn", async () => {
    const root = document.createElement("div");
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [
        {
          ok: true,
          pixels: new Uint8Array(57 * 103 * 4),
          width: 57,
          height: 103,
        },
      ],
    );
    renderSpriteBrowser(root, characterWithSprites(), sffBytes, {
      resolveSpritePixels,
      drawPixels: vi.fn(),
    });

    const viewport = root.querySelector<HTMLElement>(
      ".sprite-browser__viewport",
    );
    const resetToFit = vi.fn();
    (viewport as unknown as { resetToFit: () => void }).resetToFit = resetToFit;

    clickGroupRow(root, 0);
    root
      .querySelectorAll<HTMLButtonElement>(".sprite-browser__sprite")[0]
      .click();

    await vi.waitFor(() => {
      expect(resetToFit).toHaveBeenCalledTimes(1);
    });
  });

  it("fits the preview again when the Sprites section becomes visible after a sprite was drawn while it was hidden", async () => {
    let notify: () => void = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          notify = callback;
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    try {
      const root = document.createElement("div");
      const resolveSpritePixels = vi.fn(
        async (): Promise<SpritePixelResult[]> => [
          {
            ok: true,
            pixels: new Uint8Array(57 * 103 * 4),
            width: 57,
            height: 103,
          },
        ],
      );
      renderSpriteBrowser(root, characterWithSprites(), sffBytes, {
        resolveSpritePixels,
        drawPixels: vi.fn(),
      });
      const viewport = root.querySelector<HTMLElement>(
        ".sprite-browser__viewport",
      );
      if (!viewport) throw new Error("viewport not found");
      const resetToFit = vi.fn();
      Object.assign(viewport, { resetToFit });

      clickGroupRow(root, 0);
      root.querySelectorAll<HTMLElement>(".sprite-browser__sprite")[0].click();
      await vi.waitFor(() => expect(resetToFit).toHaveBeenCalledTimes(1));

      // The section is shown: the viewport now has a size.
      Object.defineProperty(viewport, "offsetWidth", { value: 600 });
      Object.defineProperty(viewport, "offsetHeight", { value: 400 });
      notify();

      expect(resetToFit).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("does not reset the viewport to fit when the sprite fails to decode", async () => {
    const root = document.createElement("div");
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [
        { ok: false, error: "unsupported pixel format" },
      ],
    );
    renderSpriteBrowser(root, characterWithSprites(), sffBytes, {
      resolveSpritePixels,
      drawPixels: vi.fn(),
    });

    const viewport = root.querySelector<HTMLElement>(
      ".sprite-browser__viewport",
    );
    const resetToFit = vi.fn();
    (viewport as unknown as { resetToFit: () => void }).resetToFit = resetToFit;

    clickGroupRow(root, 0);
    root
      .querySelectorAll<HTMLButtonElement>(".sprite-browser__sprite")[0]
      .click();

    await vi.waitFor(() => {
      expect(root.textContent).toContain("unsupported pixel format");
    });
    expect(resetToFit).not.toHaveBeenCalled();
  });

  it("decodes and draws the selected sprite's pixels, marking it selected", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [
        {
          ok: true,
          pixels: new Uint8Array(57 * 103 * 4),
          width: 57,
          height: 103,
        },
      ],
    );
    renderSpriteBrowser(root, characterWithSprites(), sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });

    clickGroupRow(root, 0);
    const spriteButton = root.querySelectorAll<HTMLButtonElement>(
      ".sprite-browser__sprite",
    )[0];
    spriteButton.click();

    await vi.waitFor(() => {
      expect(drawPixels).toHaveBeenCalledTimes(1);
    });

    expect(resolveSpritePixels).toHaveBeenCalledWith(
      sffBytes,
      [[0, 0]],
      null,
      undefined,
    );
    const [canvasArg, pixelsArg, widthArg, heightArg] =
      drawPixels.mock.calls[0];
    expect(canvasArg).toBeInstanceOf(HTMLCanvasElement);
    expect(widthArg).toBe(57);
    expect(heightArg).toBe(103);
    expect(pixelsArg).toBeInstanceOf(Uint8Array);

    expect(spriteButton.hasAttribute("selected")).toBe(true);
  });

  it("shows a clear error placeholder instead of a broken image for an unsupported/corrupt sprite", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const resolveSpritePixels = vi.fn(
      async (): Promise<SpritePixelResult[]> => [
        { ok: false, error: "unsupported pixel format" },
      ],
    );
    renderSpriteBrowser(root, characterWithSprites(), sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });

    clickGroupRow(root, 0);
    root
      .querySelectorAll<HTMLButtonElement>(".sprite-browser__sprite")[0]
      .click();

    await vi.waitFor(() => {
      expect(root.textContent).toContain("unsupported pixel format");
    });
    expect(drawPixels).not.toHaveBeenCalled();
  });

  it("discards a slower, superseded decode instead of overwriting a newer selection", async () => {
    const root = document.createElement("div");
    const drawPixels = vi.fn();
    const first = deferred<SpritePixelResult[]>();
    const second = deferred<SpritePixelResult[]>();
    const calls: number[] = [];
    const resolveSpritePixels = vi.fn(async () => {
      calls.push(calls.length);
      return calls.length === 1 ? first.promise : second.promise;
    });

    renderSpriteBrowser(root, characterWithSprites(), sffBytes, {
      resolveSpritePixels,
      drawPixels,
    });
    const viewport = root.querySelector<HTMLElement>(
      ".sprite-browser__viewport",
    );
    const resetToFit = vi.fn();
    (viewport as unknown as { resetToFit: () => void }).resetToFit = resetToFit;
    clickGroupRow(root, 0);
    const [spriteA, spriteB] = root.querySelectorAll<HTMLButtonElement>(
      ".sprite-browser__sprite",
    );

    spriteA.click();
    spriteB.click();

    // B's (second, faster) response resolves first.
    second.resolve([
      { ok: true, pixels: new Uint8Array(20 * 20 * 4), width: 20, height: 20 },
    ]);
    await vi.waitFor(() => {
      expect(drawPixels).toHaveBeenCalledTimes(1);
    });

    // A's (first, slower) response resolves after — must be discarded since
    // B is the current selection.
    first.resolve([
      {
        ok: true,
        pixels: new Uint8Array(57 * 103 * 4),
        width: 57,
        height: 103,
      },
    ]);
    await Promise.resolve();
    await Promise.resolve();

    expect(drawPixels).toHaveBeenCalledTimes(1);
    expect(drawPixels.mock.calls[0][2]).toBe(20);
    expect(resetToFit).toHaveBeenCalledTimes(1);
  });

  it("shows a loading indicator while a decode is in flight", async () => {
    const root = document.createElement("div");
    const pending = deferred<SpritePixelResult[]>();
    const resolveSpritePixels = vi.fn(async () => pending.promise);

    renderSpriteBrowser(root, characterWithSprites(), sffBytes, {
      resolveSpritePixels,
      drawPixels: vi.fn(),
    });
    clickGroupRow(root, 0);
    root
      .querySelectorAll<HTMLButtonElement>(".sprite-browser__sprite")[0]
      .click();

    expect(root.textContent).toContain("Loading");

    pending.resolve([
      {
        ok: true,
        pixels: new Uint8Array(57 * 103 * 4),
        width: 57,
        height: 103,
      },
    ]);
    await Promise.resolve();
  });

  it("replaces all previous content and state when called again with a different character", () => {
    const root = document.createElement("div");
    renderSpriteBrowser(root, characterWithSprites(), sffBytes);
    renderSpriteBrowser(root, null, null);
    expect(root.children).toHaveLength(0);
  });

  describe("beginner-mode group tooltip (backlog item 022)", () => {
    afterEach(() => {
      resetPreferencesForTests();
    });

    it("keeps the info icon hidden when beginner mode is off", () => {
      const root = document.createElement("div");
      renderSpriteBrowser(root, characterWithSprites(), sffBytes);

      expect(root.querySelector<HTMLElement>(".info-tooltip")?.hidden).toBe(
        true,
      );
    });

    it("shows exactly one info icon near the heading, explaining a sprite group, when beginner mode is on", () => {
      setBeginnerMode(true);
      const root = document.createElement("div");
      renderSpriteBrowser(root, characterWithSprites(), sffBytes);

      const tooltips = root.querySelectorAll(".info-tooltip");
      expect(tooltips).toHaveLength(1);
      expect(tooltips[0].textContent).toContain("same group index");
    });

    it("does not leak a stale subscription across repeated renders", () => {
      const root = document.createElement("div");
      renderSpriteBrowser(root, characterWithSprites(), sffBytes);
      renderSpriteBrowser(root, characterWithSprites(), sffBytes);

      setBeginnerMode(true);

      expect(root.querySelectorAll(".info-tooltip")).toHaveLength(1);
    });
  });
  it("is told a sprite to show: it opens its group, chooses the sprite and says which it is", () => {
    const root = document.createElement("div");
    const handle = renderSpriteBrowser(root, characterWithSprites(), sffBytes, {
      resolveSpritePixels: vi.fn(async () => [
        { ok: true as const, pixels: new Uint8Array(4), width: 1, height: 1 },
      ]),
      drawPixels: vi.fn(),
    });
    expect(handle.hasSprite(1, 0)).toBe(true);
    expect(handle.hasSprite(1, 5)).toBe(false);
    expect(root.querySelectorAll(".sprite-browser__sprite")).toHaveLength(0);

    expect(handle.showSprite(1, 0)).toBe(true);
    const rows = root.querySelectorAll(".sprite-browser__sprite");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.hasAttribute("selected")).toBe(true);
    expect(
      rows[0]?.closest(".sprite-browser__sprites")?.hasAttribute("hidden"),
    ).toBe(false);
    expect(
      root
        .querySelectorAll(".sprite-browser__group-toggle")[1]
        ?.hasAttribute("expanded"),
    ).toBe(true);
    expect(handle.showSprite(1, 5)).toBe(false);
  });

  it("keeps working with a group already open: the sprite is chosen, no row made twice", () => {
    const root = document.createElement("div");
    const handle = renderSpriteBrowser(root, characterWithSprites(), sffBytes, {
      resolveSpritePixels: vi.fn(async () => [
        { ok: true as const, pixels: new Uint8Array(4), width: 1, height: 1 },
      ]),
      drawPixels: vi.fn(),
    });
    clickGroupRow(root, 0);
    handle.showSprite(0, 1);
    expect(root.querySelectorAll(".sprite-browser__sprite")).toHaveLength(2);
    expect(
      root.querySelector(".sprite-browser__sprite[selected]")?.textContent,
    ).toContain("0, 1");
  });
});
