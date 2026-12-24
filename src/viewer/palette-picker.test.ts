import { afterEach, describe, expect, it, vi } from "vitest";
import type { GatheredFile } from "../input/folder-entries.ts";
import {
  resetPreferencesForTests,
  setBeginnerMode,
} from "../preferences/preferences.ts";
import type { SpritePixelResult } from "../wasm/bridge.ts";
import type { CharacterData } from "../wasm/types.ts";
import { renderPalettePicker } from "./palette-picker.ts";

/** A file as the folder picker gathered it: the file itself, and its path from the picked folder's parent. */
function folderEntry(name: string, relativePath = `kfm/${name}`): GatheredFile {
  return { file: new File([new Uint8Array(768)], name), relativePath };
}

function fixtureCharacter(
  overrides: Partial<CharacterData> = {},
): CharacterData {
  return {
    name: "Kung Fu Man",
    animations: [],
    sprites: [
      {
        index: 0,
        sprites: [
          {
            group: 0,
            image: 0,
            width: 100,
            height: 200,
            axisX: 50,
            axisY: 190,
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
    ...overrides,
  };
}

const sffBytes = new Uint8Array([1, 2, 3]);

/** What `<wuik-file-button>` reports once the chooser returns an accepted file. */
function pickFile(button: HTMLElement, file: File): void {
  button.dispatchEvent(
    new CustomEvent("wuik-files-selected", {
      detail: { files: [file], rejected: [] },
      bubbles: true,
    }),
  );
}

function actFile(name = "custom.act"): File {
  return new File([new Uint8Array(768)], name);
}

function okPixels(): SpritePixelResult {
  return { ok: true, pixels: new Uint8Array(4), width: 1, height: 1 };
}

function need<T>(el: T | null, what: string): T {
  if (!el) throw new Error(`${what} not found`);
  return el;
}

function status(root: HTMLElement): HTMLElement {
  return need(
    root.querySelector<HTMLElement>(".palette-picker__status"),
    "status",
  );
}

function resetButton(root: HTMLElement): HTMLButtonElement {
  return need(
    root.querySelector<HTMLButtonElement>('[data-action="reset-palette"]'),
    "reset button",
  );
}

function uploadInput(root: HTMLElement): HTMLElement {
  return need(
    root.querySelector<HTMLElement>(".palette-picker__upload-button"),
    "upload button",
  );
}

describe("renderPalettePicker", () => {
  it("renders nothing when no character is loaded", () => {
    const root = document.createElement("div");
    renderPalettePicker(root, null, null, { onPaletteChange: vi.fn() });
    expect(root.children).toHaveLength(0);
  });

  it("lists the character's referenced palette files, one tag button each", () => {
    const root = document.createElement("div");
    renderPalettePicker(
      root,
      fixtureCharacter({ palettes: ["kfm1.act", "kfm2.act"] }),
      sffBytes,
      { onPaletteChange: vi.fn() },
    );
    expect(root.textContent).toContain("2 palette files");
    const names = Array.from(
      root.querySelectorAll(".palette-picker__referenced-name wuik-button"),
    ).map((el) => el.textContent);
    expect(names).toEqual(["kfm1.act", "kfm2.act"]);
  });

  it("offers the upload as a wuik-file-button taking only .act files, with no native file input of its own", () => {
    const root = document.createElement("div");
    renderPalettePicker(root, fixtureCharacter(), sffBytes, {
      onPaletteChange: vi.fn(),
    });

    const button = uploadInput(root);
    expect(button.tagName.toLowerCase()).toBe("wuik-file-button");
    expect(button.getAttribute("accept")).toBe(".act");
    expect(button.textContent).toBe("Load palette override (.act)");
    expect(root.querySelector('input[type="file"]')).toBeNull();
  });

  it("opens with a section header describing what a palette override does", () => {
    const root = document.createElement("div");
    renderPalettePicker(root, fixtureCharacter(), sffBytes, {
      onPaletteChange: vi.fn(),
    });
    const header = root.querySelector("wuik-section-header");
    expect(header?.getAttribute("heading")).toBe("Palette");
    expect(header?.hasAttribute("description")).toBe(false);
    expect(
      header?.querySelector('wuik-help-hint[slot="help"]')?.textContent,
    ).toBe(
      "Preview an external .act palette on every sprite and animation frame.",
    );
  });

  it("shows an explicit empty state when the character references no palette files", () => {
    const root = document.createElement("div");
    renderPalettePicker(root, fixtureCharacter({ palettes: [] }), sffBytes, {
      onPaletteChange: vi.fn(),
    });
    expect(root.textContent).toContain("references no external palette files");
  });

  it("starts with the reset button disabled and the default-palette status", () => {
    const root = document.createElement("div");
    renderPalettePicker(root, fixtureCharacter(), sffBytes, {
      onPaletteChange: vi.fn(),
    });
    expect(resetButton(root).hasAttribute("disabled")).toBe(true);
    expect(status(root).textContent).toContain("own palette");
  });

  it("probe-validates an uploaded file, then applies it and shows it as active", async () => {
    const onPaletteChange = vi.fn();
    const resolveSpritePixels = vi.fn().mockResolvedValue([okPixels()]);
    const readFileBytes = vi.fn().mockResolvedValue(new Uint8Array(768));
    const root = document.createElement("div");
    renderPalettePicker(root, fixtureCharacter(), sffBytes, {
      onPaletteChange,
      readFileBytes,
      resolveSpritePixels,
    });

    pickFile(uploadInput(root), actFile("kfm1.act"));
    await vi.waitFor(() => {
      expect(onPaletteChange).toHaveBeenCalled();
    });

    expect(resolveSpritePixels).toHaveBeenCalledWith(
      sffBytes,
      [[0, 0]],
      expect.any(Uint8Array),
      undefined,
    );
    expect(onPaletteChange).toHaveBeenCalledWith(expect.any(Uint8Array));
    expect(status(root).textContent).toContain("kfm1.act");
    expect(resetButton(root).hasAttribute("disabled")).toBe(false);
  });

  it("shows the bridge's own error for an invalid/wrong-sized .act file, and does not apply it", async () => {
    const onPaletteChange = vi.fn();
    const resolveSpritePixels = vi.fn().mockResolvedValue([
      {
        ok: false,
        error: "sff: external .act palette is 3 bytes, want exactly 768",
      },
    ]);
    const root = document.createElement("div");
    renderPalettePicker(root, fixtureCharacter(), sffBytes, {
      onPaletteChange,
      readFileBytes: vi.fn().mockResolvedValue(new Uint8Array(3)),
      resolveSpritePixels,
    });

    pickFile(uploadInput(root), actFile("bad.act"));
    await vi.waitFor(() => {
      expect(status(root).textContent).toContain("768");
    });

    expect(onPaletteChange).not.toHaveBeenCalled();
    expect(resetButton(root).hasAttribute("disabled")).toBe(true);
  });

  it("keeps a previously active override unchanged when a later upload fails validation", async () => {
    const onPaletteChange = vi.fn();
    // The preview also decodes the sprite, so the result depends on the
    // palette bytes (the bad file starts with 2), not on the call order.
    const resolveSpritePixels = vi.fn(
      async (
        _sff: Uint8Array,
        _requests: unknown,
        override: Uint8Array | null,
      ): Promise<SpritePixelResult[]> =>
        override?.[0] === 2
          ? [{ ok: false, error: "not a valid palette" }]
          : [okPixels()],
    );
    const root = document.createElement("div");
    renderPalettePicker(root, fixtureCharacter(), sffBytes, {
      onPaletteChange,
      readFileBytes: vi.fn(async (file: File) =>
        new Uint8Array(768).fill(file.name === "bad.act" ? 2 : 1),
      ),
      resolveSpritePixels,
      drawPixels: vi.fn(),
    });

    pickFile(uploadInput(root), actFile("good.act"));
    await vi.waitFor(() =>
      expect(status(root).textContent).toContain("good.act"),
    );

    pickFile(uploadInput(root), actFile("bad.act"));
    await vi.waitFor(() =>
      expect(status(root).textContent).toContain("not a valid palette"),
    );

    // still shows the last *applied* override, not the failed one
    expect(onPaletteChange).toHaveBeenCalledTimes(1);
    expect(resetButton(root).hasAttribute("disabled")).toBe(false);
  });

  it("resets to the character's own palette on demand", async () => {
    const onPaletteChange = vi.fn();
    const root = document.createElement("div");
    renderPalettePicker(root, fixtureCharacter(), sffBytes, {
      onPaletteChange,
      readFileBytes: vi.fn().mockResolvedValue(new Uint8Array(768)),
      resolveSpritePixels: vi.fn().mockResolvedValue([okPixels()]),
    });

    pickFile(uploadInput(root), actFile("kfm1.act"));
    await vi.waitFor(() =>
      expect(resetButton(root).hasAttribute("disabled")).toBe(false),
    );

    resetButton(root).click();
    expect(onPaletteChange).toHaveBeenLastCalledWith(null);
    expect(resetButton(root).hasAttribute("disabled")).toBe(true);
    expect(status(root).textContent).toContain("own palette");
  });

  it("accepts an upload optimistically (no probe) when the character has no sprites to validate against", async () => {
    const onPaletteChange = vi.fn();
    const resolveSpritePixels = vi.fn();
    const root = document.createElement("div");
    renderPalettePicker(root, fixtureCharacter({ sprites: [] }), sffBytes, {
      onPaletteChange,
      readFileBytes: vi.fn().mockResolvedValue(new Uint8Array(768)),
      resolveSpritePixels,
    });

    pickFile(uploadInput(root), actFile("kfm1.act"));
    await vi.waitFor(() => expect(onPaletteChange).toHaveBeenCalled());

    expect(resolveSpritePixels).not.toHaveBeenCalled();
  });

  it("re-probes and re-applies when the same file is uploaded a second time", async () => {
    const onPaletteChange = vi.fn();
    const resolveSpritePixels = vi.fn().mockResolvedValue([okPixels()]);
    const root = document.createElement("div");
    renderPalettePicker(root, fixtureCharacter(), sffBytes, {
      onPaletteChange,
      readFileBytes: vi.fn().mockResolvedValue(new Uint8Array(768)),
      resolveSpritePixels,
    });

    const file = actFile("kfm1.act");
    pickFile(uploadInput(root), file);
    await vi.waitFor(() => expect(onPaletteChange).toHaveBeenCalledTimes(1));

    pickFile(uploadInput(root), file);
    await vi.waitFor(() => expect(onPaletteChange).toHaveBeenCalledTimes(2));
  });

  describe("beginner-mode palette-override tooltip (backlog item 022)", () => {
    afterEach(() => {
      resetPreferencesForTests();
    });

    it("keeps the info icon hidden when beginner mode is off", () => {
      const root = document.createElement("div");
      renderPalettePicker(root, fixtureCharacter(), sffBytes, {
        onPaletteChange: vi.fn(),
      });

      expect(root.querySelector<HTMLElement>(".info-tooltip")?.hidden).toBe(
        true,
      );
    });

    it("shows an info icon explaining a palette override when beginner mode is on", () => {
      setBeginnerMode(true);
      const root = document.createElement("div");
      renderPalettePicker(root, fixtureCharacter(), sffBytes, {
        onPaletteChange: vi.fn(),
      });

      const tooltip = root.querySelector<HTMLElement>(".info-tooltip");
      expect(tooltip?.hidden).toBe(false);
      expect(tooltip?.textContent).toContain("external color table");
    });

    it("does not leak a stale subscription across repeated renders", () => {
      const root = document.createElement("div");
      renderPalettePicker(root, fixtureCharacter(), sffBytes, {
        onPaletteChange: vi.fn(),
      });
      renderPalettePicker(root, fixtureCharacter(), sffBytes, {
        onPaletteChange: vi.fn(),
      });

      setBeginnerMode(true);

      expect(root.querySelectorAll(".info-tooltip")).toHaveLength(1);
    });
  });

  describe("palette files named by the character (live preview)", () => {
    function tag(root: HTMLElement, name: string): HTMLElement {
      const item = Array.from(
        root.querySelectorAll<HTMLElement>(".palette-picker__referenced-name"),
      ).find((el) => el.textContent?.startsWith(name));
      return need(item ?? null, `tag ${name}`);
    }
    function tagButton(root: HTMLElement, name: string): HTMLElement {
      return need(
        tag(root, name).querySelector<HTMLElement>("wuik-button"),
        "tag button",
      );
    }

    it("applies a palette file named by the character, found in the folder the user already gave, with one click", async () => {
      const onPaletteChange = vi.fn();
      const readFileBytes = vi.fn().mockResolvedValue(new Uint8Array(768));
      const root = document.createElement("div");
      const entry = folderEntry("kfm1.act", "kfm/colors/KFM1.act");
      renderPalettePicker(
        root,
        fixtureCharacter({ palettes: ["colors/kfm1.act"] }),
        sffBytes,
        {
          onPaletteChange,
          readFileBytes,
          resolveSpritePixels: vi.fn().mockResolvedValue([okPixels()]),
          drawPixels: vi.fn(),
          folderFiles: [entry],
        },
      );

      tagButton(root, "colors/kfm1.act").click();

      await vi.waitFor(() => expect(onPaletteChange).toHaveBeenCalledTimes(1));
      expect(readFileBytes).toHaveBeenCalledWith(entry.file);
      expect(status(root).textContent).toContain("kfm1.act");
      expect(tagButton(root, "colors/kfm1.act").hasAttribute("pressed")).toBe(
        true,
      );
    });

    it("shows a palette file that is not in the folder as disabled, with the reason written next to it", () => {
      const onPaletteChange = vi.fn();
      const root = document.createElement("div");
      renderPalettePicker(
        root,
        fixtureCharacter({ palettes: ["kfm1.act"] }),
        sffBytes,
        {
          onPaletteChange,
          resolveSpritePixels: vi.fn().mockResolvedValue([okPixels()]),
          drawPixels: vi.fn(),
          folderFiles: [folderEntry("other.act")],
        },
      );

      const button = tagButton(root, "kfm1.act");
      expect(button.hasAttribute("disabled")).toBe(true);
      expect(tag(root, "kfm1.act").textContent).toContain(
        "not found in the selected folder",
      );
    });

    it("disables a palette file whose name matches several files in the folder, saying so", () => {
      const root = document.createElement("div");
      renderPalettePicker(
        root,
        fixtureCharacter({ palettes: ["kfm1.act"] }),
        sffBytes,
        {
          onPaletteChange: vi.fn(),
          resolveSpritePixels: vi.fn().mockResolvedValue([okPixels()]),
          drawPixels: vi.fn(),
          folderFiles: [
            folderEntry("kfm1.act", "a/kfm1.act"),
            folderEntry("kfm1.act", "b/kfm1.act"),
          ],
        },
      );

      expect(tagButton(root, "kfm1.act").hasAttribute("disabled")).toBe(true);
      expect(tag(root, "kfm1.act").textContent).toContain(
        "several files with this name in the folder",
      );
    });

    it("draws the character's standing sprite (0, 0) on the page, with its own colours first and the override's once applied", async () => {
      const resolveSpritePixels = vi.fn().mockResolvedValue([okPixels()]);
      const drawPixels = vi.fn();
      const root = document.createElement("div");
      const character = fixtureCharacter({
        sprites: [
          {
            index: 0,
            sprites: [
              {
                group: 0,
                image: 3,
                width: 1,
                height: 1,
                axisX: 0,
                axisY: 0,
                palette: 0,
              },
              {
                group: 0,
                image: 0,
                width: 1,
                height: 1,
                axisX: 0,
                axisY: 0,
                palette: 0,
              },
            ],
          },
        ],
      });
      renderPalettePicker(root, character, sffBytes, {
        onPaletteChange: vi.fn(),
        readFileBytes: vi.fn().mockResolvedValue(new Uint8Array(768)),
        resolveSpritePixels,
        drawPixels,
      });

      await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(1));
      expect(resolveSpritePixels.mock.calls[0].slice(0, 3)).toEqual([
        sffBytes,
        [[0, 0]],
        null,
      ]);

      pickFile(uploadInput(root), actFile());
      await vi.waitFor(() => expect(drawPixels).toHaveBeenCalledTimes(2));
      const lastCall = resolveSpritePixels.mock.calls.at(-1);
      expect(lastCall?.[1]).toEqual([[0, 0]]);
      expect(lastCall?.[2]).toBeInstanceOf(Uint8Array);
    });

    it("falls back to the first sprite of the sheet when there is no sprite (0, 0)", async () => {
      const resolveSpritePixels = vi.fn().mockResolvedValue([okPixels()]);
      const root = document.createElement("div");
      renderPalettePicker(
        root,
        fixtureCharacter({
          sprites: [
            {
              index: 9000,
              sprites: [
                {
                  group: 9000,
                  image: 1,
                  width: 1,
                  height: 1,
                  axisX: 0,
                  axisY: 0,
                  palette: 0,
                },
              ],
            },
          ],
        }),
        sffBytes,
        { onPaletteChange: vi.fn(), resolveSpritePixels, drawPixels: vi.fn() },
      );

      await vi.waitFor(() => expect(resolveSpritePixels).toHaveBeenCalled());
      expect(resolveSpritePixels.mock.calls[0][1]).toEqual([[9000, 1]]);
    });

    it("shows the override's 256 colours as swatches, index 0 being the file's last colour", async () => {
      const bytes = new Uint8Array(768);
      bytes.set([10, 20, 30], 0); // first triplet = palette index 255
      bytes.set([40, 50, 60], 765); // last triplet = palette index 0
      const root = document.createElement("div");
      renderPalettePicker(root, fixtureCharacter(), sffBytes, {
        onPaletteChange: vi.fn(),
        readFileBytes: vi.fn().mockResolvedValue(bytes),
        resolveSpritePixels: vi.fn().mockResolvedValue([okPixels()]),
        drawPixels: vi.fn(),
      });
      expect(root.querySelectorAll(".palette-picker__swatch")).toHaveLength(0);
      expect(
        root.querySelector(".palette-picker__swatches-empty")?.textContent,
      ).toBe(
        "Each sprite uses its own palette. Load a palette file to see its 256 colours.",
      );

      pickFile(uploadInput(root), actFile());
      await vi.waitFor(() =>
        expect(root.querySelectorAll(".palette-picker__swatch")).toHaveLength(
          256,
        ),
      );
      const swatches = Array.from(
        root.querySelectorAll<HTMLElement>(".palette-picker__swatch"),
      );
      expect(swatches[0].style.backgroundColor).toBe("rgb(40, 50, 60)");
      expect(swatches[255].style.backgroundColor).toBe("rgb(10, 20, 30)");
      expect(swatches[0].title).toBe("0: #28323c");
    });

    it("goes back to no swatches and the sprite's own colours on reset", async () => {
      const drawPixels = vi.fn();
      const root = document.createElement("div");
      renderPalettePicker(root, fixtureCharacter(), sffBytes, {
        onPaletteChange: vi.fn(),
        readFileBytes: vi.fn().mockResolvedValue(new Uint8Array(768)),
        resolveSpritePixels: vi.fn().mockResolvedValue([okPixels()]),
        drawPixels,
      });
      pickFile(uploadInput(root), actFile());
      await vi.waitFor(() =>
        expect(root.querySelectorAll(".palette-picker__swatch")).toHaveLength(
          256,
        ),
      );

      resetButton(root).click();

      expect(root.querySelectorAll(".palette-picker__swatch")).toHaveLength(0);
    });
  });
  describe("the palette the character is drawn with before anyone picks one", () => {
    function render(extra: Partial<CharacterData> = {}) {
      const onPaletteChange = vi.fn();
      const root = document.createElement("div");
      const entry = folderEntry("kfm1.act", "kfm/colors/KFM1.act");
      const readFileBytes = vi
        .fn()
        .mockResolvedValue(new Uint8Array(768).fill(7));
      renderPalettePicker(
        root,
        fixtureCharacter({
          palettes: ["colors/kfm1.act"],
          defaultPalette: "colors/kfm1.act",
          ...extra,
        }),
        sffBytes,
        {
          onPaletteChange,
          readFileBytes,
          resolveSpritePixels: vi.fn().mockResolvedValue([okPixels()]),
          drawPixels: vi.fn(),
          folderFiles: [entry],
        },
      );
      return { root, onPaletteChange };
    }

    it("is applied everywhere at once, found in the folder", async () => {
      const { root, onPaletteChange } = render();
      await vi.waitFor(() => expect(onPaletteChange).toHaveBeenCalledTimes(1));
      expect(onPaletteChange).toHaveBeenCalledWith(expect.any(Uint8Array));
      expect(status(root).textContent).toContain("kfm1.act");
    });

    it("is what Reset goes back to, and Reset is off while it is the one in use", async () => {
      const { root, onPaletteChange } = render();
      await vi.waitFor(() => expect(onPaletteChange).toHaveBeenCalledTimes(1));
      expect(resetButton(root).hasAttribute("disabled")).toBe(true);
      pickFile(uploadInput(root), actFile("other.act"));
      await vi.waitFor(() => expect(onPaletteChange).toHaveBeenCalledTimes(2));
      expect(resetButton(root).hasAttribute("disabled")).toBe(false);
      resetButton(root).click();
      await vi.waitFor(() => expect(onPaletteChange).toHaveBeenCalledTimes(3));
      expect(status(root).textContent).toContain("kfm1.act");
    });

    it("changes nothing when its file is not in the folder", async () => {
      const onPaletteChange = vi.fn();
      renderPalettePicker(
        document.createElement("div"),
        fixtureCharacter({ palettes: ["x.act"], defaultPalette: "x.act" }),
        sffBytes,
        { onPaletteChange, drawPixels: vi.fn(), folderFiles: [] },
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(onPaletteChange).not.toHaveBeenCalled();
    });
  });
  describe("a 3D character's palette variants", () => {
    function model(variants: string[]) {
      return {
        bytes: new Uint8Array([1]),
        info: {
          clips: [],
          variants,
          character: { scale: 1, groundOrigin: [0, 0, 0], rootBone: "r" },
        },
      } as unknown as CharacterData["model3d"];
    }

    it("offers each variant of the model by its name, and tells the slot picked", () => {
      const onPaletteSlotChange = vi.fn();
      const root = document.createElement("div");
      renderPalettePicker(
        root,
        fixtureCharacter({ model3d: model(["pal1", "pal2"]) }),
        sffBytes,
        { onPaletteChange: vi.fn(), onPaletteSlotChange },
      );
      const buttons = [
        ...root.querySelectorAll<HTMLElement>(".palette-picker__variant"),
      ];
      expect(buttons.map((b) => b.textContent)).toEqual(["pal1", "pal2"]);
      expect(buttons[0]?.hasAttribute("pressed")).toBe(true);

      buttons[1]?.click();

      expect(onPaletteSlotChange).toHaveBeenCalledWith(2);
      expect(buttons[1]?.hasAttribute("pressed")).toBe(true);
      expect(buttons[0]?.hasAttribute("pressed")).toBe(false);
      expect(
        root.querySelector(".palette-picker__variants-status")?.textContent,
      ).toBe("Model drawn in pal2.");
    });

    it("says a model with no variant has only its own materials", () => {
      const root = document.createElement("div");
      renderPalettePicker(
        root,
        fixtureCharacter({ model3d: model([]) }),
        sffBytes,
        {
          onPaletteChange: vi.fn(),
        },
      );
      expect(root.querySelector(".palette-picker__variant")).toBeNull();
      expect(
        root.querySelector(".palette-picker__variants-status")?.textContent,
      ).toBe(
        "The model has no palette variant: it is drawn with its own materials.",
      );
    });

    it("shows nothing but the variants when the character has no sprite sheet: no .act to load, no note about palette files", () => {
      const root = document.createElement("div");
      renderPalettePicker(
        root,
        fixtureCharacter({
          sprites: [],
          model: "hero.glb",
          model3d: model(["pal1", "pal2"]),
        }),
        new Uint8Array(0),
        { onPaletteChange: vi.fn() },
      );
      expect(root.querySelector(".palette-picker__variants")).not.toBeNull();
      expect(root.querySelector(".palette-picker__referenced")).toBeNull();
      expect(root.querySelector(".palette-picker__upload-button")).toBeNull();
      expect(root.querySelector('[data-action="reset-palette"]')).toBeNull();
      expect(root.textContent).not.toContain("no external palette files");
    });

    it("keeps the .act part when the character has sprites beside its model", () => {
      const root = document.createElement("div");
      renderPalettePicker(
        root,
        fixtureCharacter({ model: "hero.glb", model3d: model(["pal1"]) }),
        sffBytes,
        { onPaletteChange: vi.fn() },
      );
      expect(
        root.querySelector(".palette-picker__upload-button"),
      ).not.toBeNull();
    });

    it("has no such part for a sprite character", () => {
      const root = document.createElement("div");
      renderPalettePicker(root, fixtureCharacter(), sffBytes, {
        onPaletteChange: vi.fn(),
      });
      expect(root.querySelector(".palette-picker__variants")).toBeNull();
    });
  });
});
