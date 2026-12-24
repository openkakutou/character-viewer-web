import { describe, expect, it } from "vitest";
import { setSectionHeader } from "./section-header.ts";

function header(): HTMLElement {
  return document.createElement("wuik-section-header");
}

describe("setSectionHeader", () => {
  it("puts the title in the heading and the explanation in a help hint, not in a second line", () => {
    const element = header();
    element.setAttribute("description", "an old second line");
    setSectionHeader(element, "Sounds", "Play a sound, stop it with Escape.");

    expect(element.getAttribute("heading")).toBe("Sounds");
    expect(element.hasAttribute("description")).toBe(false);
    const hint = element.querySelector('wuik-help-hint[slot="help"]');
    expect(hint?.textContent).toBe("Play a sound, stop it with Escape.");
    expect(hint?.getAttribute("label")).toBe("About Sounds");
  });

  it("keeps one hint when it is set again, as a language change does", () => {
    const element = header();
    setSectionHeader(element, "Sounds", "Play a sound.");
    setSectionHeader(element, "Sons", "Jouez un son.");

    expect(element.querySelectorAll("wuik-help-hint")).toHaveLength(1);
    expect(element.getAttribute("heading")).toBe("Sons");
    expect(element.querySelector("wuik-help-hint")?.textContent).toBe(
      "Jouez un son.",
    );
    expect(element.querySelector("wuik-help-hint")?.getAttribute("label")).toBe(
      "About Sons",
    );
  });

  it("leaves the actions the header already holds where they are", () => {
    const element = header();
    const actions = document.createElement("div");
    actions.slot = "actions";
    element.appendChild(actions);
    setSectionHeader(element, "Animation", "Play it.");

    expect(element.querySelector('[slot="actions"]')).toBe(actions);
  });
});
