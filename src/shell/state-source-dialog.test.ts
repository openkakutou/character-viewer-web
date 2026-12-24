import { describe, expect, it } from "vitest";
import type { StateSource, StateSourceReader } from "../viewer/state-source.ts";
import { createStateSourceDialog } from "./state-source-dialog.ts";

function reader(
  sources: Record<number, StateSource[]>,
  animations: Record<number, StateSource[]> = {},
): StateSourceReader {
  return {
    read: async (state) => sources[state] ?? [],
    readAnimation: async (number) => animations[number] ?? [],
  };
}

const source: StateSource = {
  file: "hero.cns",
  kind: "cns",
  firstLine: 5,
  lastLine: 9,
  text: "[Statedef 200]\ntype = S",
  markedLine: null,
};

describe("createStateSourceDialog", () => {
  it("shows each state's lines read only, with the file and the lines of the file, coloured", async () => {
    const dialog = createStateSourceDialog(() => reader({ 200: [source] }));
    await dialog.show([{ state: 200 }]);

    expect(dialog.element.hasAttribute("open")).toBe(true);
    expect(dialog.element.querySelector('[slot="heading"]')?.textContent).toBe(
      "Source of state 200",
    );
    expect(
      dialog.element.querySelector(".state-source__caption")?.textContent,
    ).toBe("hero.cns, lines 5 to 9");
    const field = dialog.element.querySelector<
      HTMLElement & { highlight?: unknown }
    >("wuik-code-field");
    expect(field?.hasAttribute("readonly")).toBe(true);
    expect(field?.getAttribute("value")).toBe(source.text);
    expect(field?.getAttribute("label")).toBe("hero.cns");
    expect(field?.getAttribute("first-line")).toBe("5");
    const tokens = (field?.highlight as (text: string) => { type?: string }[])(
      source.text,
    );
    expect(tokens.some((token) => token.type === "keyword")).toBe(true);
  });

  it("says a state no file the viewer reads defines, and names several states in one heading", async () => {
    const dialog = createStateSourceDialog(() => reader({ 200: [source] }));
    await dialog.show([{ state: 200 }, { state: 999 }]);
    expect(dialog.element.querySelector('[slot="heading"]')?.textContent).toBe(
      "Source of the states 200, 999",
    );
    const notes = [...dialog.element.querySelectorAll(".state-source__none")];
    expect(notes.map((note) => note.textContent)).toEqual([
      "No file the viewer can read defines state 999.",
    ]);
  });

  it("gives the lines of a block it could not place as a plain caption", async () => {
    const dialog = createStateSourceDialog(() =>
      reader({
        7: [{ ...source, kind: "zss", firstLine: null, lastLine: null }],
      }),
    );
    await dialog.show([{ state: 7 }]);
    expect(
      dialog.element.querySelector(".state-source__caption")?.textContent,
    ).toBe("hero.cns");
    expect(
      dialog.element
        .querySelector("wuik-code-field")
        ?.hasAttribute("first-line"),
    ).toBe(false);
  });

  it("marks the line it was opened for, in the file's own numbers", async () => {
    const dialog = createStateSourceDialog(() =>
      reader({ 200: [{ ...source, markedLine: 7 }] }),
    );
    await dialog.show([{ state: 200, mark: { kind: "anim" } }]);
    const field = dialog.element.querySelector("wuik-code-field");
    expect(field?.getAttribute("marked-line")).toBe("7");
  });

  it("marks nothing when the reader found no line", async () => {
    const dialog = createStateSourceDialog(() => reader({ 200: [source] }));
    await dialog.show([{ state: 200, mark: { kind: "anim" } }]);
    expect(
      dialog.element
        .querySelector("wuik-code-field")
        ?.hasAttribute("marked-line"),
    ).toBe(false);
  });

  it("asks the reader for the mark of each state", async () => {
    const seen: unknown[] = [];
    const spy: StateSourceReader = {
      read: async (state, mark) => {
        seen.push([state, mark]);
        return [];
      },
      readAnimation: async () => [],
    };
    const dialog = createStateSourceDialog(() => spy);
    await dialog.show([
      { state: 3301, mark: { kind: "changeState", target: 3109 } },
    ]);
    expect(seen).toEqual([[3301, { kind: "changeState", target: 3109 }]]);
  });

  it("shows the lines of an animation, the frame marked, with its own heading and none-message", async () => {
    const air: StateSource = { ...source, file: "hero.air", markedLine: 8 };
    const dialog = createStateSourceDialog(() => reader({}, { 500: [air] }));
    await dialog.show([{ animation: 500, frame: 3 }]);
    expect(dialog.element.querySelector('[slot="heading"]')?.textContent).toBe(
      "Source of animation 500",
    );
    expect(
      dialog.element
        .querySelector("wuik-code-field")
        ?.getAttribute("marked-line"),
    ).toBe("8");
    await dialog.show([{ animation: 9 }]);
    expect(
      dialog.element.querySelector(".state-source__none")?.textContent,
    ).toBe("No file the viewer can read defines animation 9.");
  });
});
