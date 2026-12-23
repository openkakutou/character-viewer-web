// Tests for the "Beginner mode" toggle rendered inside the Preferences
// popup (backlog item 022): a labelled `<wuik-switch>` reflecting/driving
// the shared session-scoped preferences.ts state.
import { afterEach, describe, expect, it } from "vitest";
import { renderBeginnerModeToggle } from "./beginner-mode-toggle.ts";
import {
  isBeginnerMode,
  resetPreferencesForTests,
  setBeginnerMode,
} from "./preferences.ts";

type SwitchLike = HTMLElement & { checked: boolean };

function switchIn(root: HTMLElement): SwitchLike | null {
  return root.querySelector<SwitchLike>("wuik-switch");
}

/**
 * A `<wuik-switch>` reports a user toggle through its own `wuik-change`
 * event (never for a programmatic change), so a test plays the part of the
 * switch's inner checkbox: it sets the state, then fires the same event.
 */
function userFlips(toggle: SwitchLike | null, checked: boolean): void {
  if (!toggle) throw new Error("switch not found");
  toggle.checked = checked;
  toggle.dispatchEvent(
    new CustomEvent("wuik-change", {
      detail: { checked, indeterminate: false },
      bubbles: true,
    }),
  );
}

describe("renderBeginnerModeToggle", () => {
  afterEach(() => {
    resetPreferencesForTests();
  });

  it("renders a wuik-switch carrying the visible label 'Beginner mode'", () => {
    const root = document.createElement("div");
    renderBeginnerModeToggle(root);

    const toggle = switchIn(root);
    expect(toggle).not.toBeNull();
    expect(toggle?.getAttribute("label")).toBe("Beginner mode");
  });

  it("starts off, matching beginner mode's off-by-default state", () => {
    const root = document.createElement("div");
    renderBeginnerModeToggle(root);

    expect(switchIn(root)?.hasAttribute("checked")).toBe(false);
  });

  it("starts on when beginner mode is already on", () => {
    setBeginnerMode(true);
    const root = document.createElement("div");
    renderBeginnerModeToggle(root);

    expect(switchIn(root)?.hasAttribute("checked")).toBe(true);
  });

  it("renders an explanatory hint under the switch", () => {
    const root = document.createElement("div");
    renderBeginnerModeToggle(root);

    expect(root.textContent).toContain(
      "Show explanations for MUGEN/Ikemen terms across the app.",
    );
  });

  it("turns beginner mode on when the user flips the switch on", () => {
    const root = document.createElement("div");
    renderBeginnerModeToggle(root);

    userFlips(switchIn(root), true);

    expect(isBeginnerMode()).toBe(true);
  });

  it("turns beginner mode back off when the user flips it off again", () => {
    const root = document.createElement("div");
    renderBeginnerModeToggle(root);

    userFlips(switchIn(root), true);
    userFlips(switchIn(root), false);

    expect(isBeginnerMode()).toBe(false);
  });

  it("reflects a beginner-mode change made elsewhere while mounted", () => {
    const root = document.createElement("div");
    renderBeginnerModeToggle(root);
    const toggle = switchIn(root);

    setBeginnerMode(true);

    expect(toggle?.checked).toBe(true);
  });

  it("replaces previous content on repeated renders instead of appending", () => {
    const root = document.createElement("div");
    renderBeginnerModeToggle(root);
    renderBeginnerModeToggle(root);

    expect(root.querySelectorAll("wuik-switch")).toHaveLength(1);
  });
});
