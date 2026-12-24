// Tests for the launch screen (backlog item 020): the full-frame,
// first-character-load step shown before any workspace exists. Reuses the
// existing character file input widget as-is — see
// .ux/screens/launch-screen.md.
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetWasmBridgeForTests } from "../wasm/bridge.ts";
import type { WasmBridgeOptions } from "../wasm/bridge.ts";
// Registers the `wuik-*` custom elements the launch screen is made of.
import "@openkakutou/web-ui-kit";
import { renderLaunchScreen } from "./launch-screen.ts";

describe("renderLaunchScreen", () => {
  it("renders the character file input full-frame, with no toolbar or app-shell chrome", () => {
    const root = document.createElement("div");

    renderLaunchScreen(root, { onLoaded: vi.fn() });

    expect(root.querySelector(".launch-screen")).not.toBeNull();
    expect(root.querySelector("wuik-file-drop-zone")).not.toBeNull();
    expect(root.querySelector("wuik-app-shell")).toBeNull();
    expect(root.querySelector("wuik-toolbar")).toBeNull();
  });

  it("offers the theme and the language before a character is open, in a corner of its own", () => {
    const root = document.createElement("div");

    renderLaunchScreen(root, { onLoaded: vi.fn() });

    const chrome = root.querySelector(".launch-screen__chrome");
    expect(
      chrome?.querySelector("wuik-theme-switch")?.getAttribute("storage-key"),
    ).toBe("character-viewer-web-theme-choice");
    const locale = chrome?.querySelector("wuik-locale-switcher");
    expect(locale?.getAttribute("label")).toBe("Language");
    expect(root.querySelectorAll("wuik-theme-switch")).toHaveLength(1);
    expect(root.querySelectorAll("wuik-locale-switcher")).toHaveLength(1);
  });

  it("replaces previous content instead of appending on repeated renders", () => {
    const root = document.createElement("div");

    renderLaunchScreen(root, { onLoaded: vi.fn() });
    renderLaunchScreen(root, { onLoaded: vi.fn() });

    expect(root.querySelectorAll(".launch-screen")).toHaveLength(1);
    expect(root.querySelectorAll("wuik-file-drop-zone")).toHaveLength(1);
  });

  it("lists, one line per section, what the viewer shows once a character is loaded", () => {
    const root = document.createElement("div");

    renderLaunchScreen(root, { onLoaded: vi.fn() });

    const items = Array.from(
      root.querySelectorAll(".launch-screen__feature"),
    ).map((item) => item.textContent);
    expect(items).toEqual([
      "Characteristics: name, author, animation and sprite counts, states and referenced files.",
      "Palette: preview an external .act palette on every sprite and frame.",
      "Sprites: browse the whole .sff sheet, group by group, with zoom and pan.",
      "Animation: play any animation frame by frame, show its collision boxes, export a GIF.",
      "In-game preview: trigger animations as in a match.",
      "Commands: see each command's input, time and buffer, the state it leads to, and play its animation.",
      "Sounds: hear each sound of the .snd by group and number, with the states that play it.",
    ]);
  });

  it("names the app and says what it does above the folder input, so a first-time user knows where they are", () => {
    const root = document.createElement("div");

    renderLaunchScreen(root, { onLoaded: vi.fn() });

    expect(root.querySelector(".launch-screen__title")?.textContent).toBe(
      "Character Viewer",
    );
    expect(root.querySelector(".launch-screen__title")?.tagName).toBe("H1");
    expect(root.querySelector(".launch-screen__intro")?.textContent).toBe(
      "Inspect the sprites, palettes, animations and states of any MUGEN or Ikemen GO character.",
    );
  });

  it("does not call onLoaded before all 4 files are provided", () => {
    const root = document.createElement("div");
    const onLoaded = vi.fn();

    renderLaunchScreen(root, { onLoaded });

    expect(onLoaded).not.toHaveBeenCalled();
  });
});

describe("renderLaunchScreen — end-to-end character load", () => {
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

  beforeEach(() => {
    resetWasmBridgeForTests();
  });

  it("calls onLoaded with the loaded character and sffBytes once the 4 real files validate", async () => {
    const root = document.createElement("div");
    const onLoaded = vi.fn();
    renderLaunchScreen(root, { onLoaded, bridgeOptions: testOptions });

    const zone = root.querySelector("wuik-file-drop-zone");
    if (!zone) throw new Error("drop zone not found");

    const testdataDir = path.resolve(
      import.meta.dirname,
      "..",
      "wasm",
      "testdata",
    );
    const fixture = (name: string) =>
      new Uint8Array(readFileSync(path.join(testdataDir, name)));
    const textBytes = (text: string) =>
      new Uint8Array(new TextEncoder().encode(text));
    const withRelativePath = (file: File, relativePath: string): File => {
      Object.defineProperty(file, "webkitRelativePath", {
        value: relativePath,
      });
      return file;
    };

    const def = withRelativePath(
      new File(
        [
          textBytes(
            "[Info]\nname = Launch Screen Character\n\n[Files]\nsprite = ryu.sff\nanim = ryu.air\ncns = ryu.cns\n",
          ) as BufferSource,
        ],
        "ryu.def",
      ),
      "ryu/ryu.def",
    );
    const air = withRelativePath(
      new File([fixture("sample.air") as BufferSource], "ryu.air"),
      "ryu/ryu.air",
    );
    const sff = withRelativePath(
      new File([fixture("v1-basic.sff") as BufferSource], "ryu.sff"),
      "ryu/ryu.sff",
    );
    const cns = withRelativePath(
      new File([fixture("sample.cns") as BufferSource], "ryu.cns"),
      "ryu/ryu.cns",
    );

    // What the drop zone reports once its picker (or a dropped folder)
    // resolves: the files, with each path relative to the folder's parent.
    const files = [def, air, sff, cns];
    zone.dispatchEvent(
      new CustomEvent("wuik-files-selected", {
        detail: { files, paths: files.map((f) => f.webkitRelativePath) },
        bubbles: true,
      }),
    );

    await vi.waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(1));

    const [character, sffBytes] = onLoaded.mock.calls[0];
    expect(character.name).toBe("Launch Screen Character");
    expect(sffBytes).toBeInstanceOf(Uint8Array);
  });
});
