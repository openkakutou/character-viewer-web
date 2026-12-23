import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getI18n, initAppI18n } from "../i18n/i18n.ts";
import type { StateDef } from "../wasm/types.ts";
import { createAnimationList } from "./animation-list.ts";

function stateOf(number: number, anim: number): StateDef {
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

beforeAll(async () => {
  await initAppI18n();
  await getI18n()?.changeLanguage("fr");
});

afterAll(async () => {
  await getI18n()?.changeLanguage("en");
  window.localStorage.clear();
});

function visibleNumbers(root: HTMLElement): number[] {
  const rows = root.querySelectorAll<HTMLElement>(".animation-list__row");
  return [...rows]
    .filter((row) => row.closest("[hidden]") === null)
    .map((row) => Number(row.dataset.number));
}

function typeInSearch(root: HTMLElement, value: string): void {
  root
    .querySelector(".animation-list__search")
    ?.dispatchEvent(
      new CustomEvent("wuik-input", { detail: { value }, bubbles: true }),
    );
}

describe("createAnimationList in French", () => {
  function build() {
    const list = createAnimationList({
      animations: [0, 20, 5300].map((number) => ({
        number,
        frames: [],
        loopStart: 0,
      })),
      stateDefs: [stateOf(200, 5300)],
      selected: 0,
      onSelect: () => undefined,
    });
    document.body.append(list.element);
    return list;
  }

  it("writes the usual names, the groups and the states in French", () => {
    const root = build().element;
    expect(root.textContent).toContain("Marche avant");
    expect(root.textContent).toContain("Position et marche (2)");
    expect(root.textContent).toContain("État 200");
    expect(root.querySelector(".animation-list__count")?.textContent).toBe(
      "Animations : 3",
    );
  });

  it("finds a French name typed without its accents", () => {
    const root = build().element;
    typeInSearch(root, "etourdi");
    expect(visibleNumbers(root)).toEqual([5300]);
  });

  it("finds the state by the French word for it", () => {
    const root = build().element;
    typeInSearch(root, "état 200");
    expect(visibleNumbers(root)).toEqual([5300]);
  });

  it("writes everything again in English when asked after the language changed back", async () => {
    const list = build();
    await getI18n()?.changeLanguage("en");
    list.retranslate();
    expect(list.element.textContent).toContain("Walking forwards");
    expect(list.element.textContent).toContain("State 200");
    await getI18n()?.changeLanguage("fr");
  });
});
