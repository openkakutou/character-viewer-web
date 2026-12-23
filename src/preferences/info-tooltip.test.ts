// Tests for the beginner-mode info icon (backlog item 022): a
// `<wuik-help-hint>` (kit 0.24 keeps its popover inside the viewport, which
// is why the app's own bubble and placement maths are gone) shown only while
// beginner mode is on.
import { afterEach, describe, expect, it } from "vitest";
import { createInfoTooltip } from "./info-tooltip.ts";
import { resetPreferencesForTests, setBeginnerMode } from "./preferences.ts";

describe("createInfoTooltip", () => {
  afterEach(() => {
    resetPreferencesForTests();
  });

  it("is a wuik-help-hint carrying the explanation as its text and its own accessible label", () => {
    const { element } = createInfoTooltip(
      "Sprites sharing a group.",
      "What is a group?",
    );

    expect(element.tagName.toLowerCase()).toBe("wuik-help-hint");
    expect(element.textContent).toBe("Sprites sharing a group.");
    expect(element.getAttribute("label")).toBe("What is a group?");
    expect(element.classList.contains("info-tooltip")).toBe(true);
  });

  it("is hidden when beginner mode is off", () => {
    expect(createInfoTooltip("t", "l").element.hidden).toBe(true);
  });

  it("is visible when beginner mode is already on at creation time", () => {
    setBeginnerMode(true);
    expect(createInfoTooltip("t", "l").element.hidden).toBe(false);
  });

  it("follows beginner mode being turned on and off", () => {
    const { element } = createInfoTooltip("t", "l");

    setBeginnerMode(true);
    expect(element.hidden).toBe(false);
    setBeginnerMode(false);
    expect(element.hidden).toBe(true);
  });

  it("stops reacting to beginner-mode changes once destroyed", () => {
    const { element, destroy } = createInfoTooltip("t", "l");
    destroy();

    setBeginnerMode(true);

    expect(element.hidden).toBe(true);
  });

  it("retranslates its label and text via setText", () => {
    const handle = createInfoTooltip("Old text", "Old label");

    handle.setText("Nouveau texte", "Nouveau libellé");

    expect(handle.element.textContent).toBe("Nouveau texte");
    expect(handle.element.getAttribute("label")).toBe("Nouveau libellé");
  });
});
