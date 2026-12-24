import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { renderApp } from "./main.ts";
import { resetWasmBridgeForTests } from "./wasm/bridge.ts";
import type { WasmBridgeOptions } from "./wasm/bridge.ts";

/**
 * Resolves the moment `root` holds what `found` looks for, as the page
 * changes: the end of the load itself (a WASM call of a second or more on a
 * busy machine), not a poll with a time of its own. The test's own timeout is
 * the only bound.
 */
function untilFound(root: HTMLElement, found: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    if (found()) {
      resolve();
      return;
    }
    const observer = new MutationObserver(() => {
      if (!found()) return;
      observer.disconnect();
      resolve();
    });
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
}

describe("renderApp", () => {
  it("shows the launch screen (the character file input, full-frame) before any character is loaded", () => {
    const root = document.createElement("div");

    renderApp(root, "0.1.0");

    expect(root.querySelector(".launch-screen")).not.toBeNull();
    expect(root.querySelector("wuik-file-drop-zone")).not.toBeNull();
  });

  it("does not show any workspace-shell chrome before a character is loaded", () => {
    const root = document.createElement("div");

    renderApp(root, "0.1.0");

    expect(root.querySelector("wuik-app-shell")).toBeNull();
    expect(root.querySelector("wuik-tabs")).toBeNull();
  });

  it("does not show the characteristics panel, sprite browser, or animation player before any character is loaded", () => {
    const root = document.createElement("div");

    renderApp(root, "0.1.0");

    expect(root.querySelector(".characteristics-panel")).toBeNull();
    expect(root.querySelector(".sprite-browser")).toBeNull();
    expect(root.querySelector(".animation-player")).toBeNull();
  });

  it("renders without throwing for an empty version string", () => {
    const root = document.createElement("div");

    expect(() => renderApp(root, "")).not.toThrow();
    expect(root.querySelector(".launch-screen")).not.toBeNull();
  });
});

describe("renderApp — end-to-end character load", () => {
  const publicWasmDir = path.resolve(
    import.meta.dirname,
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

  it("transitions from the launch screen to the workspace shell, landing on Characteristics, once a real character finishes loading", async () => {
    const root = document.createElement("div");
    renderApp(root, "0.1.0", { bridgeOptions: testOptions });

    const zone = root.querySelector("wuik-file-drop-zone");
    if (!zone) throw new Error("drop zone not found");

    const testdataDir = path.resolve(import.meta.dirname, "wasm", "testdata");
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
            "[Info]\nname = End To End Character\n\n[Files]\nsprite = ryu.sff\nanim = ryu.air\ncns = ryu.cns\n",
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

    await untilFound(
      root,
      () => root.querySelector(".characteristics-panel") !== null,
    );

    // The launch screen is gone; the workspace shell (toolbar + sidebar)
    // has replaced it entirely.
    expect(root.querySelector(".launch-screen")).toBeNull();
    expect(root.querySelector("wuik-app-shell")).not.toBeNull();
    expect(root.querySelector('[slot="toolbar"]')?.textContent).toContain(
      "v0.1.0",
    );
    expect(root.querySelector('[slot="toolbar"]')?.textContent).toContain(
      "End To End Character",
    );

    expect(
      root
        .querySelector(".characteristics-panel wuik-section-header")
        ?.getAttribute("heading"),
    ).toBe("End To End Character");
    const animCount = root.querySelector(
      ".characteristics-panel__stat--animations dd",
    );
    expect(animCount?.textContent).toBe("2");
    // sample.cns declares Statedefs 0, -1, and 200 — sorted ascending.
    const stateItems = Array.from(
      root.querySelectorAll(".characteristics-panel__states-list li"),
    ).map((el) => el.textContent);
    expect(stateItems).toEqual(["-1", "0", "200", "300"]);

    // The other sections are built when they are first opened.
    expect(root.querySelector(".sprite-browser")).toBeNull();
    const openSection = async (index: number): Promise<void> => {
      await untilFound(
        root,
        () =>
          (root
            .querySelector("wuik-tabs")
            ?.shadowRoot?.querySelectorAll('[role="tab"]').length ?? 0) > index,
      );
      root
        .querySelector("wuik-tabs")
        ?.shadowRoot?.querySelectorAll<HTMLElement>('[role="tab"]')
        [index]?.click();
    };

    // v1-basic.sff carries exactly one sprite group with one sprite.
    await openSection(2);
    await untilFound(
      root,
      () => root.querySelector(".sprite-browser") !== null,
    );
    expect(
      root
        .querySelector(".sprite-browser wuik-section-header")
        ?.getAttribute("heading"),
    ).toBe("Sprites (1)");

    // sample.air declares 2 animations; the player defaults to the first.
    await openSection(3);
    await untilFound(
      root,
      () => root.querySelector(".animation-player") !== null,
    );
    await untilFound(root, () =>
      /^Frame 1 \/ \d+$/.test(
        root.querySelector(".animation-player__frame-counter")?.textContent ??
          "",
      ),
    );
  });
});
