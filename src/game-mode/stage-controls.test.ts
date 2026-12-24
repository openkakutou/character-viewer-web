import { describe, expect, it, vi } from "vitest";
import { createStageControls } from "./stage-controls.ts";

function toggle(element: HTMLElement, checked: boolean): void {
  const control = element.querySelector<HTMLElement & { checked?: boolean }>(
    ".stage-controls__collision",
  );
  if (control === null) throw new Error("no collision switch");
  control.checked = checked;
  control.dispatchEvent(
    new CustomEvent("wuik-change", { detail: { checked }, bubbles: true }),
  );
}

describe("createStageControls", () => {
  it("has the boxes switch off, a Step button that waits for something to step through, and no frame counted", () => {
    const controls = createStageControls();
    expect(
      controls.element.querySelector(".stage-controls__collision"),
    ).not.toBeNull();
    expect(
      controls.element
        .querySelector(".stage-controls__step")
        ?.hasAttribute("disabled"),
    ).toBe(true);
    expect(
      controls.element.querySelector(".stage-controls__frame")?.textContent,
    ).toBe("");
  });

  it("tells the section when the boxes are shown or hidden", () => {
    const controls = createStageControls();
    const listener = vi.fn();
    controls.onCollisionChange(listener);
    toggle(controls.element, true);
    toggle(controls.element, false);
    expect(listener.mock.calls).toEqual([[true], [false]]);
  });

  it("steps only when it is allowed to, and counts the frame shown", () => {
    const controls = createStageControls();
    const onStep = vi.fn();
    controls.onStep(onStep);
    const step = controls.element.querySelector<HTMLElement>(
      ".stage-controls__step",
    );
    controls.setSteppable(true);
    expect(step?.hasAttribute("disabled")).toBe(false);
    step?.click();
    expect(onStep).toHaveBeenCalledTimes(1);
    controls.setFrame(1, 6);
    expect(
      controls.element.querySelector(".stage-controls__frame")?.textContent,
    ).toBe("Frame 2 / 6");
    controls.setSteppable(false);
    expect(step?.hasAttribute("disabled")).toBe(true);
    controls.setFrame(null, 0);
    expect(
      controls.element.querySelector(".stage-controls__frame")?.textContent,
    ).toBe("");
  });
});
