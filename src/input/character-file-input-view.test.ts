import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Registers the `wuik-*` custom elements, so the drop zone and the radio
// group are the real components, not inert unknown elements.
import "@openkakutou/web-ui-kit";
import { initAppI18n } from "../i18n/i18n.ts";
import { resetWasmBridgeForTests } from "../wasm/bridge.ts";
import type { WasmBridgeOptions } from "../wasm/bridge.ts";
import type { CharacterData } from "../wasm/types.ts";
import { renderCharacterFileInput } from "./character-file-input-view.ts";

const publicWasmDir = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "public",
  "wasm",
);
const testOptions: WasmBridgeOptions = {
  fetchWasmExecSource: async () =>
    readFileSync(path.join(publicWasmDir, "wasm_exec.js"), "utf-8"),
  fetchWasmBytes: async () =>
    new Uint8Array(readFileSync(path.join(publicWasmDir, "character.wasm"))),
};

const testdataDir = path.resolve(import.meta.dirname, "..", "wasm", "testdata");
function fixtureBytes(name: string): Uint8Array {
  return new Uint8Array(readFileSync(path.join(testdataDir, name)));
}

function defText(name = "File Input Test Character", basename = "ryu"): string {
  return `[Info]\nname = ${name}\n\n[Files]\nsprite = ${basename}.sff\nanim = ${basename}.air\ncns = ${basename}.cns\n`;
}

function makeFile(name: string, contents: BlobPart | Uint8Array = "x"): File {
  return new File([contents as BufferSource], name);
}

function withRelativePath(file: File, relativePath: string): File {
  Object.defineProperty(file, "webkitRelativePath", { value: relativePath });
  return file;
}

function status(root: HTMLElement): HTMLElement {
  return root.querySelector('[role="status"]') as HTMLElement;
}

function dropZone(root: HTMLElement): HTMLElement {
  return root.querySelector("wuik-file-drop-zone") as HTMLElement;
}

/**
 * Plays the part of the drop zone's own picker/drop handling: reports the
 * folder through the same `wuik-files-selected` event (files plus each
 * path relative to the folder's parent) the real component fires.
 */
async function selectViaPicker(
  root: HTMLElement,
  files: File[],
): Promise<void> {
  dropZone(root).dispatchEvent(
    new CustomEvent("wuik-files-selected", {
      detail: {
        files,
        paths: files.map((file) => file.webkitRelativePath),
      },
      bubbles: true,
    }),
  );
  await vi.waitFor(() => {
    if (status(root).textContent?.toLowerCase().includes("reading")) {
      throw new Error("still loading");
    }
  });
}

function requiredFolderFiles(name?: string): File[] {
  return [
    withRelativePath(makeFile("ryu.def", defText(name)), "ryu/ryu.def"),
    withRelativePath(
      makeFile("ryu.air", fixtureBytes("sample.air")),
      "ryu/ryu.air",
    ),
    withRelativePath(
      makeFile("ryu.sff", fixtureBytes("v1-basic.sff")),
      "ryu/ryu.sff",
    ),
    withRelativePath(
      makeFile("ryu.cns", fixtureBytes("sample.cns")),
      "ryu/ryu.cns",
    ),
  ];
}

describe("renderCharacterFileInput", () => {
  beforeEach(() => {
    resetWasmBridgeForTests();
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("shows a folder-specific prompt in the idle state, not the old per-file prompt", () => {
    const root = document.createElement("div");
    renderCharacterFileInput(root, { onLoaded: vi.fn() });

    expect(root.querySelector(".file-input__label")?.textContent).toContain(
      "folder",
    );
    expect(root.querySelectorAll(".file-input__slot")).toHaveLength(0);
  });

  it("takes the folder through a wuik-file-drop-zone in folder mode, announcing its status politely", () => {
    const root = document.createElement("div");
    renderCharacterFileInput(root, { onLoaded: vi.fn() });

    const zone = dropZone(root);
    expect(zone.hasAttribute("directory")).toBe(true);
    expect(zone.querySelector(".file-input__label")?.textContent).toContain(
      "folder",
    );
    expect(root.querySelector('input[type="file"]')).toBeNull();
    expect(status(root).getAttribute("aria-live")).toBe("polite");
  });

  it("adds nothing of its own inside the drop zone's prompt: the kit zone has its own action", () => {
    const root = document.createElement("div");
    renderCharacterFileInput(root, { onLoaded: vi.fn() });

    expect(dropZone(root).querySelector("wuik-button")).toBeNull();
  });

  it("auto-loads and calls onLoaded once a folder picked via the folder input resolves completely", async () => {
    const root = document.createElement("div");
    const onLoaded = vi.fn();
    renderCharacterFileInput(root, { onLoaded, bridgeOptions: testOptions });

    await selectViaPicker(root, requiredFolderFiles("Picker Test Character"));

    expect(onLoaded).toHaveBeenCalledTimes(1);
    const [character, sffBytes] = onLoaded.mock.calls[0] as [
      CharacterData,
      Uint8Array,
    ];
    expect(character.name).toBe("Picker Test Character");
    expect(sffBytes).toEqual(fixtureBytes("v1-basic.sff"));
    // The gathered folder travels with the character, so the palette page can look its named files up.
    const folderFiles = onLoaded.mock.calls[0][2] as { relativePath: string }[];
    expect(folderFiles.map((entry) => entry.relativePath)).toEqual([
      "ryu/ryu.def",
      "ryu/ryu.air",
      "ryu/ryu.sff",
      "ryu/ryu.cns",
    ]);
    expect(status(root).textContent).toContain("Picker Test Character");
  });

  it("shows a picker naming both candidates when the folder has two .def files, and loads the one confirmed", async () => {
    const root = document.createElement("div");
    const onLoaded = vi.fn();
    renderCharacterFileInput(root, { onLoaded, bridgeOptions: testOptions });

    const defA = withRelativePath(
      makeFile("ryu.def", defText("Ryu", "ryu")),
      "ryu/ryu.def",
    );
    const defB = withRelativePath(
      makeFile("ken.def", defText("Ken", "ken")),
      "ken/ken.def",
    );
    await selectViaPicker(root, [
      defA,
      defB,
      ...requiredFolderFiles().slice(1),
      withRelativePath(
        makeFile("ken.air", fixtureBytes("sample.air")),
        "ken/ken.air",
      ),
      withRelativePath(
        makeFile("ken.sff", fixtureBytes("v1-basic.sff")),
        "ken/ken.sff",
      ),
      withRelativePath(
        makeFile("ken.cns", fixtureBytes("sample.cns")),
        "ken/ken.cns",
      ),
    ]);

    const group = root.querySelector("wuik-radio-group");
    const options = Array.from(root.querySelectorAll("wuik-radio-option"));
    expect(options.map((option) => option.textContent)).toEqual([
      "ryu/ryu.def",
      "ken/ken.def",
    ]);
    expect(
      root.querySelector(".file-input__selection-legend")?.textContent,
    ).toBe("Which file is the character?");

    const confirmButton = root.querySelector<HTMLElement>(
      '[data-action="confirm-selection"]',
    );
    expect(confirmButton?.tagName.toLowerCase()).toBe("wuik-button");
    expect(confirmButton?.hasAttribute("disabled")).toBe(true);

    // Confirming before anything is chosen loads nothing.
    confirmButton?.click();
    expect(onLoaded).not.toHaveBeenCalled();

    group?.dispatchEvent(
      new CustomEvent("wuik-change", { detail: { value: "0" } }),
    );
    expect(confirmButton?.hasAttribute("disabled")).toBe(false);

    confirmButton?.click();

    await vi.waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(1));
    const [character] = onLoaded.mock.calls[0] as [CharacterData, unknown];
    expect(character.name).toBe("Ryu");
  });

  it("shows a clear error naming the missing referenced file, without calling onLoaded, when a required file can't be found", async () => {
    const root = document.createElement("div");
    const onLoaded = vi.fn();
    renderCharacterFileInput(root, { onLoaded, bridgeOptions: testOptions });

    const files = requiredFolderFiles().filter((f) => !f.name.endsWith(".sff"));
    await selectViaPicker(root, files);

    expect(onLoaded).not.toHaveBeenCalled();
    expect(status(root).textContent).toContain("ryu.sff");
    expect(status(root).classList.contains("file-input__status--error")).toBe(
      true,
    );
  });

  it("puts the drop zone in its error state, not its green accepted one, when the folder could not be loaded", async () => {
    const root = document.createElement("div");
    renderCharacterFileInput(root, {
      onLoaded: vi.fn(),
      bridgeOptions: testOptions,
    });

    await selectViaPicker(
      root,
      requiredFolderFiles().filter((f) => !f.name.endsWith(".sff")),
    );

    expect(dropZone(root).getAttribute("error")).toBe(
      "This folder could not be loaded.",
    );
  });

  it("leaves the drop zone without an error while loading and after a good load", async () => {
    const root = document.createElement("div");
    renderCharacterFileInput(root, {
      onLoaded: vi.fn(),
      bridgeOptions: testOptions,
    });

    await selectViaPicker(root, requiredFolderFiles());

    expect(dropZone(root).hasAttribute("error")).toBe(false);
  });

  it("reports no .def file found, without calling onLoaded, for a folder with none", async () => {
    const root = document.createElement("div");
    const onLoaded = vi.fn();
    renderCharacterFileInput(root, { onLoaded, bridgeOptions: testOptions });

    await selectViaPicker(root, [
      withRelativePath(makeFile("readme.txt"), "pack/readme.txt"),
    ]);

    expect(onLoaded).not.toHaveBeenCalled();
    expect(status(root).textContent).toContain(".def");
  });

  it("shows a clear error instead of crashing when a resolved file's contents are malformed", async () => {
    const root = document.createElement("div");
    const onLoaded = vi.fn();
    renderCharacterFileInput(root, { onLoaded, bridgeOptions: testOptions });

    const files = requiredFolderFiles().map((f) =>
      f.name.endsWith(".sff")
        ? withRelativePath(
            makeFile("ryu.sff", "this is not a valid .sff file"),
            "ryu/ryu.sff",
          )
        : f,
    );

    await expect(selectViaPicker(root, files)).resolves.not.toThrow();

    expect(onLoaded).not.toHaveBeenCalled();
    expect(status(root).textContent).toContain("sprite");
  });

  it("lets the user choose a different folder after an error, clearing the previous error and returning focus to the zone", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    renderCharacterFileInput(root, {
      onLoaded: vi.fn(),
      bridgeOptions: testOptions,
    });

    await selectViaPicker(root, [
      withRelativePath(makeFile("readme.txt"), "pack/readme.txt"),
    ]);
    expect(status(root).classList.contains("file-input__status--error")).toBe(
      true,
    );

    const firstZone = dropZone(root);
    const reset = vi.fn();
    const focus = vi.fn();
    Object.assign(firstZone, { reset, focus });
    root.querySelector<HTMLElement>('[data-action="reset"]')?.click();

    expect(status(root).textContent).toBe("");
    expect(status(root).classList.contains("file-input__status--error")).toBe(
      false,
    );
    // The same zone is cleared with the kit's own reset(), and takes focus.
    expect(dropZone(root)).toBe(firstZone);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(firstZone.hasAttribute("error")).toBe(false);
  });

  it("shows loading feedback while the folder is being read and the character loaded", async () => {
    const root = document.createElement("div");
    const onLoaded = vi.fn();
    renderCharacterFileInput(root, { onLoaded, bridgeOptions: testOptions });

    const files = requiredFolderFiles();
    dropZone(root).dispatchEvent(
      new CustomEvent("wuik-files-selected", {
        detail: { files, paths: files.map((f) => f.webkitRelativePath) },
        bubbles: true,
      }),
    );

    expect(status(root).textContent).toContain("Reading");
    expect(dropZone(root).hasAttribute("disabled")).toBe(true);
    const bar = root.querySelector<HTMLElement>(".file-input__progress");
    expect(bar?.tagName).toBe("WUIK-PROGRESS");
    expect(bar?.hidden).toBe(false);
    expect(bar?.hasAttribute("value")).toBe(false);

    await vi.waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(1));
    expect(bar?.hidden).toBe(true);
  });

  it("replaces previous content instead of appending on repeated renders", () => {
    const root = document.createElement("div");

    renderCharacterFileInput(root, { onLoaded: vi.fn() });
    renderCharacterFileInput(root, { onLoaded: vi.fn() });

    expect(root.querySelectorAll("wuik-file-drop-zone")).toHaveLength(1);
  });

  describe("live locale switching", () => {
    afterEach(async () => {
      window.localStorage.clear();
    });

    it("retranslates the always-visible static labels and an already-shown error status in place when the locale changes", async () => {
      const instance = await initAppI18n();
      await instance.changeLanguage("en");
      const root = document.createElement("div");
      const onLoaded = vi.fn();
      renderCharacterFileInput(root, { onLoaded, bridgeOptions: testOptions });

      await selectViaPicker(root, [
        withRelativePath(makeFile("readme.txt"), "pack/readme.txt"),
      ]);
      expect(onLoaded).not.toHaveBeenCalled();
      expect(status(root).textContent).toContain(".def");

      await instance.changeLanguage("fr");

      expect(root.querySelector(".file-input__label")?.textContent).toContain(
        "dossier",
      );
      expect(root.querySelector('[data-action="reset"]')?.textContent).toBe(
        "Choisir un autre dossier",
      );
      // The error status retranslates too, in the new locale, without
      // losing its error styling.
      expect(status(root).textContent).toContain(".def");
      expect(status(root).classList.contains("file-input__status--error")).toBe(
        true,
      );

      await instance.changeLanguage("en");
    });
  });
});
