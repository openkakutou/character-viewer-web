// The beginner-mode info icon (backlog item 022): a `<wuik-help-hint>` next
// to a MUGEN/Ikemen term, shown only while beginner mode is on. Until kit
// 0.24 this was the app's own icon, bubble and placement maths, because the
// kit's popover started off the screen edge on a narrow viewport; it now
// stays inside the viewport, so the kit element does everything the app's did
// (hover, focus, click, Escape). See
// .vibe/decisions/022-beginner-mode-tooltip-widget-and-placement.md.
import { isBeginnerMode, onBeginnerModeChange } from "./preferences.ts";

export interface InfoTooltipHandle {
  /** The element to insert next to the term it explains -- `hidden` unless beginner mode is on. */
  element: HTMLElement;
  /** Retranslates the label and the explanation in place (a locale change). */
  setText(text: string, accessibleLabel: string): void;
  /** Unsubscribes from beginner-mode changes. Call before discarding `element` (a fresh render/character switch). */
  destroy(): void;
}

/**
 * Creates one info icon. `text` is the plain-language explanation;
 * `accessibleLabel` is the button's own name (e.g. "What is a Statedef?"),
 * distinct from the explanation itself.
 */
export function createInfoTooltip(
  text: string,
  accessibleLabel: string,
): InfoTooltipHandle {
  const hint = document.createElement("wuik-help-hint");
  hint.className = "info-tooltip";
  hint.setAttribute("label", accessibleLabel);
  hint.textContent = text;
  hint.hidden = !isBeginnerMode();

  const unsubscribe = onBeginnerModeChange(() => {
    hint.hidden = !isBeginnerMode();
  });

  return {
    element: hint,
    setText(nextText, nextAccessibleLabel) {
      hint.textContent = nextText;
      hint.setAttribute("label", nextAccessibleLabel);
    },
    destroy: unsubscribe,
  };
}
