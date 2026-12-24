// What the two playing sections (In-game preview, Commands) share beside their
// stage to check a move frame by frame: a switch for the hit boxes, a Step
// button for when playback is stopped, and the frame counted. The Animation
// section has its own, with play and pause.
import { onLocaleChange, t } from "../i18n/i18n.ts";

export interface StageControls {
  element: HTMLElement;
  onCollisionChange(listener: (shown: boolean) => void): void;
  onStep(listener: () => void): void;
  /** Whether Step can be pressed: something is selected and playback is stopped. */
  setSteppable(steppable: boolean): void;
  /** The frame shown (counting from 0) of `total`; `null` when nothing is shown. */
  setFrame(index: number | null, total: number): void;
  destroy(): void;
}

export function createStageControls(): StageControls {
  const element = document.createElement("div");
  element.className = "stage-controls";

  const collision = document.createElement("wuik-switch");
  collision.className = "stage-controls__collision";
  const step = document.createElement("wuik-button");
  step.className = "stage-controls__step";
  step.setAttribute("variant", "secondary");
  step.setAttribute("disabled", "");
  const frame = document.createElement("span");
  frame.className = "stage-controls__frame";
  frame.setAttribute("role", "status");
  element.append(collision, step, frame);

  let shown: { index: number; total: number } | null = null;
  function paintTexts(): void {
    collision.setAttribute(
      "label",
      t("stageControls.collisionLabel", "Show collision boxes"),
    );
    step.textContent = t("stageControls.stepButton", "Step");
    frame.textContent =
      shown === null
        ? ""
        : t("stageControls.frame", "Frame {{current}} / {{total}}", {
            current: String(shown.index + 1),
            total: String(shown.total),
          });
  }
  paintTexts();
  const unsubscribe = onLocaleChange(paintTexts);

  const collisionListeners: ((shown: boolean) => void)[] = [];
  collision.addEventListener("wuik-change", (event) => {
    const checked = (event as CustomEvent<{ checked: boolean }>).detail.checked;
    for (const listener of collisionListeners) listener(checked);
  });
  const stepListeners: (() => void)[] = [];
  step.addEventListener("click", () => {
    if (step.hasAttribute("disabled")) return;
    for (const listener of stepListeners) listener();
  });

  return {
    element,
    onCollisionChange: (listener) => collisionListeners.push(listener),
    onStep: (listener) => stepListeners.push(listener),
    setSteppable(steppable) {
      step.toggleAttribute("disabled", !steppable);
    },
    setFrame(index, total) {
      shown = index === null ? null : { index, total };
      paintTexts();
    },
    destroy: unsubscribe,
  };
}
