import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Animation, StateDef } from "../wasm/types.ts";
import { createAnimationList, matchesQuery } from "./animation-list.ts";

function animation(number: number): Animation {
  return { number, frames: [], loopStart: 0 };
}

function state(number: number, anim: number): StateDef {
  return {
    number,
    type: "S",
    moveType: "A",
    physics: "S",
    anim,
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
  };
}

const NUMBERS = [0, 5, 20, 21, 200, 201, 230, 1000, 1010, 3000, 5000, 5003];

function build(overrides: { onSelect?: (n: number) => void } = {}) {
  const onSelect = overrides.onSelect ?? vi.fn();
  const list = createAnimationList({
    animations: NUMBERS.map(animation),
    stateDefs: [state(200, 200), state(210, 230), state(3000, 3000)],
    selected: 0,
    onSelect,
  });
  document.body.append(list.element);
  return { list, onSelect };
}

function searchFor(root: HTMLElement, value: string): void {
  const search = root.querySelector(".animation-list__search") as HTMLElement;
  search.dispatchEvent(
    new CustomEvent("wuik-input", { detail: { value }, bubbles: true }),
  );
}

/** Numbers of the rows a user sees: the row and every part around it unhidden. */
function visibleNumbers(root: HTMLElement): number[] {
  const rows = root.querySelectorAll<HTMLElement>(".animation-list__row");
  return [...rows]
    .filter((row) => row.closest("[hidden]") === null)
    .map((row) => Number(row.dataset.number));
}

function groupLabels(root: HTMLElement): string[] {
  const toggles = root.querySelectorAll<HTMLElement>(
    ".animation-list__group-toggle",
  );
  return [...toggles]
    .filter((toggle) => toggle.closest("[hidden]") === null)
    .map((toggle) => (toggle.textContent ?? "").replace(/\s+/g, " ").trim());
}

function rowOf(root: HTMLElement, number: number): HTMLElement {
  const row = root.querySelector<HTMLElement>(
    `.animation-list__row[data-number="${number}"]`,
  );
  if (row === null) throw new Error(`no row for ${number}`);
  return row;
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe("matchesQuery", () => {
  const entry = {
    number: 230,
    name: "Walking forwards",
    states: [210],
  };

  it("matches the start of the number", () => {
    expect(matchesQuery(entry, "23")).toBe(true);
    expect(matchesQuery(entry, "30")).toBe(false);
  });

  it("matches the start of any word of the name, whatever the case", () => {
    expect(matchesQuery(entry, "FORW")).toBe(true);
    expect(matchesQuery(entry, "ward")).toBe(false);
  });

  it("matches the number of a state that plays the animation", () => {
    expect(matchesQuery(entry, "210")).toBe(true);
    expect(matchesQuery(entry, "state 210")).toBe(true);
  });

  it("asks for every word typed", () => {
    expect(matchesQuery(entry, "walking 230")).toBe(true);
    expect(matchesQuery(entry, "walking 999")).toBe(false);
  });

  it("matches everything for an empty or blank query", () => {
    expect(matchesQuery(entry, "")).toBe(true);
    expect(matchesQuery(entry, "   ")).toBe(true);
  });

  it("does not say 'state' for an animation no state plays", () => {
    expect(
      matchesQuery({ number: 7, name: undefined, states: [] }, "state"),
    ).toBe(false);
  });
});

describe("createAnimationList", () => {
  it("shows one row per animation, with its number and, when it has one, its usual name", () => {
    const { list } = build();
    const root = list.element;
    expect(rowOf(root, 20).textContent).toContain("Walking forwards");
    expect(rowOf(root, 20).textContent).toContain("20");
    expect(rowOf(root, 200).textContent).not.toContain("Walking");
    expect(root.querySelectorAll(".animation-list__row")).toHaveLength(
      NUMBERS.length,
    );
  });

  it("says which states play an animation when the data says so", () => {
    const { list } = build();
    expect(rowOf(list.element, 200).textContent).toContain("State 200");
    expect(rowOf(list.element, 230).textContent).toContain("State 210");
    expect(rowOf(list.element, 201).textContent).not.toContain("State");
  });

  it("groups the usual names by theme and the other numbers by the hundred, with a count", () => {
    const { list } = build();
    expect(groupLabels(list.element)).toEqual([
      "Stance and walking (4)",
      "Being hit (1)",
      "200 to 299 (3)",
      "1000 to 1099 (2)",
      "3000 to 3099 (1)",
      "5000 to 5099 (1)",
    ]);
  });

  it("opens only the group of the animation selected at the start", () => {
    const { list } = build();
    expect(visibleNumbers(list.element)).toEqual([0, 5, 20, 21]);
  });

  it("opens and closes a group from its header", () => {
    const { list } = build();
    const header = [
      ...list.element.querySelectorAll<HTMLElement>(
        ".animation-list__group-toggle",
      ),
    ].find((toggle) => toggle.textContent?.includes("200 to 299"));
    header?.click();
    expect(visibleNumbers(list.element)).toEqual([0, 5, 20, 21, 200, 201, 230]);
    header?.click();
    expect(visibleNumbers(list.element)).toEqual([0, 5, 20, 21]);
  });

  it("finds an animation by its usual name, opening its group", () => {
    const { list } = build();
    searchFor(list.element, "walk");
    expect(visibleNumbers(list.element)).toEqual([20, 21]);
  });

  it("finds animations by number: every number that starts with what is typed", () => {
    const { list } = build();
    searchFor(list.element, "20");
    expect(visibleNumbers(list.element)).toEqual([20, 200, 201]);
  });

  it("finds an animation by the state that plays it", () => {
    const { list } = build();
    searchFor(list.element, "state 210");
    expect(visibleNumbers(list.element)).toEqual([230]);
  });

  it("hides the groups with no match and counts the matches, in each group and in all", () => {
    const { list } = build();
    searchFor(list.element, "20");
    expect(groupLabels(list.element)).toEqual([
      "Stance and walking (1)",
      "200 to 299 (2)",
    ]);
    const count = list.element.querySelector(".animation-list__count");
    expect(count?.textContent).toBe("Animations: 3 of 12");
  });

  it("says so when nothing matches, and says it in the status line too", () => {
    const { list } = build();
    searchFor(list.element, "zzz");
    expect(visibleNumbers(list.element)).toEqual([]);
    const empty = list.element.querySelector<HTMLElement>(
      ".animation-list__empty",
    );
    expect(empty?.hidden).toBe(false);
    expect(empty?.textContent).toBe("No animation matches \u201Czzz\u201D.");
  });

  it("puts the list back as it was when the search is cleared", () => {
    const { list } = build();
    searchFor(list.element, "walk");
    searchFor(list.element, "");
    expect(visibleNumbers(list.element)).toEqual([0, 5, 20, 21]);
    const empty = list.element.querySelector<HTMLElement>(
      ".animation-list__empty",
    );
    expect(empty?.hidden).toBe(true);
    expect(
      list.element.querySelector(".animation-list__count")?.textContent,
    ).toBe("Animations: 12");
  });

  it("selects an animation on a click, marks only that row and reports it", () => {
    const { list, onSelect } = build();
    searchFor(list.element, "20");
    rowOf(list.element, 200).click();
    expect(onSelect).toHaveBeenCalledWith(200);
    expect(rowOf(list.element, 200).hasAttribute("selected")).toBe(true);
    expect(rowOf(list.element, 20).hasAttribute("selected")).toBe(false);
  });

  it("selects the first match on Enter in the search field", () => {
    const { list, onSelect } = build();
    searchFor(list.element, "state 210");
    const search = list.element.querySelector(".animation-list__search");
    search?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(onSelect).toHaveBeenCalledWith(230);
  });

  it("does not select anything on Enter when nothing matches", () => {
    const { list, onSelect } = build();
    searchFor(list.element, "zzz");
    list.element
      .querySelector(".animation-list__search")
      ?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("marks and shows the animation chosen from outside", () => {
    const { list } = build();
    list.select(1010);
    expect(rowOf(list.element, 1010).hasAttribute("selected")).toBe(true);
    expect(visibleNumbers(list.element)).toContain(1010);
  });

  it("lists states beyond the third as a count, not one by one", () => {
    const list = createAnimationList({
      animations: [animation(400)],
      stateDefs: [
        state(400, 400),
        state(410, 400),
        state(420, 400),
        state(430, 400),
        state(440, 400),
      ],
      selected: 400,
      onSelect: () => undefined,
    });
    expect(rowOf(list.element, 400).textContent).toContain(
      "States 400, 410, 420 and 2 more",
    );
  });
  it("moves the focus from the search field to the first match with the Down arrow", () => {
    const { list } = build();
    const row = rowOf(list.element, 230);
    const shadow = row.shadowRoot as ShadowRoot;
    const button = shadow.querySelector("button");
    searchFor(list.element, "state 210");
    list.element
      .querySelector(".animation-list__search")
      ?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
      );
    expect(shadow.activeElement).toBe(button);
  });

  it("keeps a group closed by hand during a search until the search changes", () => {
    const { list } = build();
    searchFor(list.element, "20");
    const header = [
      ...list.element.querySelectorAll<HTMLElement>(
        ".animation-list__group-toggle",
      ),
    ].find((toggle) => toggle.textContent?.includes("200 to 299"));
    header?.click();
    expect(visibleNumbers(list.element)).toEqual([20]);
    searchFor(list.element, "200");
    expect(visibleNumbers(list.element)).toEqual([200]);
  });
  it("opens only as many matching groups as keep the list short, the others staying one click away", () => {
    const numbers = Array.from({ length: 300 }, (_, i) => 1000 + i);
    const list = createAnimationList({
      animations: numbers.map(animation),
      stateDefs: [],
      selected: 1000,
      onSelect: () => undefined,
    });
    document.body.append(list.element);
    searchFor(list.element, "1");

    expect(visibleNumbers(list.element)).toHaveLength(100);
    expect(groupLabels(list.element)).toEqual([
      "1000 to 1099 (100)",
      "1100 to 1199 (100)",
      "1200 to 1299 (100)",
    ]);
    const second = list.element.querySelectorAll<HTMLElement>(
      ".animation-list__group-toggle",
    )[1];
    second?.click();
    expect(visibleNumbers(list.element)).toHaveLength(200);
  }, 30_000);
  it("reveals an animation from outside: opens its group, marks it, clears a search that hides it", () => {
    const { list } = build();
    searchFor(list.element, "walk");
    expect(visibleNumbers(list.element)).toEqual([20, 21]);
    expect(list.reveal(1000)).toBe(true);
    expect(visibleNumbers(list.element)).toContain(1000);
    expect(rowOf(list.element, 1000).hasAttribute("selected")).toBe(true);
    expect(
      list.element.querySelector(".animation-list__count")?.textContent,
    ).toBe("Animations: 12");
  });

  it("says there is no such animation when asked to reveal one the list lacks", () => {
    const { list } = build();
    expect(list.reveal(424242)).toBe(false);
  });
});
