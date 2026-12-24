import { describe, expect, it, vi } from "vitest";
import { createSoundsSwitch } from "./sounds-switch.ts";

function flip(element: HTMLElement, checked: boolean): void {
  const toggle = element.querySelector<HTMLElement & { checked: boolean }>(
    "wuik-switch",
  );
  if (toggle === null) throw new Error("no switch");
  toggle.checked = checked;
  toggle.dispatchEvent(
    new CustomEvent("wuik-change", {
      detail: { checked, indeterminate: false },
      bubbles: true,
    }),
  );
}

describe("createSoundsSwitch", () => {
  it("is off to begin with and has a label that says what it does", () => {
    const control = createSoundsSwitch();
    expect(control.isOn()).toBe(false);
    expect(
      control.element.querySelector("wuik-switch")?.getAttribute("label"),
    ).toBe("Play its sounds");
  });

  it("tells when it is switched, and what it is", () => {
    const control = createSoundsSwitch();
    const changed = vi.fn();
    control.onChange(changed);
    flip(control.element, true);
    expect(control.isOn()).toBe(true);
    expect(changed).toHaveBeenLastCalledWith(true);
    flip(control.element, false);
    expect(changed).toHaveBeenLastCalledWith(false);
  });

  it("says once, while it is on, how many sounds cannot be told from the data", () => {
    const control = createSoundsSwitch();
    const note = control.element.querySelector<HTMLElement>(
      ".sounds-switch__note",
    );
    expect(note?.hidden).toBe(true);
    control.setUndecided(2);
    expect(note?.hidden).toBe(true);
    flip(control.element, true);
    expect(note?.hidden).toBe(false);
    expect(note?.textContent).toBe(
      "2 sounds depend on a condition or an expression, and are not played.",
    );
    control.setUndecided(1);
    expect(note?.textContent).toBe(
      "1 sound depends on a condition or an expression, and is not played.",
    );
    control.setUndecided(0);
    expect(note?.hidden).toBe(true);
  });

  it("is not shown at all when there is no sound to play", () => {
    const control = createSoundsSwitch();
    control.setAvailable(false);
    expect(control.element.hidden).toBe(true);
    control.setAvailable(true);
    expect(control.element.hidden).toBe(false);
  });
});
