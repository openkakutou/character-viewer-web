import { describe, expect, it } from "vitest";
import type { StateSource, StateSourceReader } from "../viewer/state-source.ts";
import { createStateSourceDialog } from "./state-source-dialog.ts";

function reader(sources: Record<number, StateSource[]>): StateSourceReader {
  return { read: async (state) => sources[state] ?? [] };
}

const source: StateSource = {
  file: "hero.cns",
  kind: "cns",
  firstLine: 5,
  lastLine: 9,
  text: "[Statedef 200]\ntype = S",
};

describe("createStateSourceDialog", () => {
  it("shows each state's lines read only, with the file and the lines of the file, coloured", async () => {
    const dialog = createStateSourceDialog(() => reader({ 200: [source] }));
    await dialog.show([200]);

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
    await dialog.show([200, 999]);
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
    await dialog.show([7]);
    expect(
      dialog.element.querySelector(".state-source__caption")?.textContent,
    ).toBe("hero.cns");
    expect(
      dialog.element
        .querySelector("wuik-code-field")
        ?.hasAttribute("first-line"),
    ).toBe(false);
  });
});
