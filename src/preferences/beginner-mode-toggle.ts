// The "Beginner mode" toggle rendered inside the Preferences popup (backlog
// item 022): a `<wuik-switch>`, since the option takes effect immediately.
// See .vibe/decisions/022-beginner-mode-tooltip-widget-and-placement.md.
import { onLocaleChange, t } from "../i18n/i18n.ts";
import {
  isBeginnerMode,
  onBeginnerModeChange,
  setBeginnerMode,
} from "./preferences.ts";

/**
 * `renderBeginnerModeToggle` is only ever really invoked once per session,
 * but tests call it repeatedly -- torn down at the top of every call,
 * before a fresh one is made, so a locale-change/beginner-mode subscription
 * from a previous call never accumulates or fires against content no
 * longer on the page. See .vibe/decisions/019-i18n-integration-approach.md.
 */
let currentUnsubscribeLocaleChange: (() => void) | undefined;
let currentUnsubscribeBeginnerModeChange: (() => void) | undefined;

/**
 * Renders the "Beginner mode" switch+hint into `root`, replacing
 * its previous content. Starts checked/unchecked to match the current
 * session-wide state, stays in sync with any later change made elsewhere
 * (defensive -- today the only such change is this very checkbox), and
 * flips the shared state immediately on click.
 */
export function renderBeginnerModeToggle(root: HTMLElement): void {
  currentUnsubscribeLocaleChange?.();
  currentUnsubscribeLocaleChange = undefined;
  currentUnsubscribeBeginnerModeChange?.();
  currentUnsubscribeBeginnerModeChange = undefined;
  root.replaceChildren();

  const wrapper = document.createElement("div");
  wrapper.className = "preferences-popup__toggle";

  const toggle = document.createElement("wuik-switch") as HTMLElement & {
    checked: boolean;
  };
  toggle.setAttribute(
    "label",
    t("preferences.beginnerModeLabel", "Beginner mode"),
  );
  toggle.toggleAttribute("checked", isBeginnerMode());

  const hint = document.createElement("p");
  hint.className = "preferences-popup__hint";
  hint.textContent = t(
    "preferences.beginnerModeHint",
    "Show explanations for MUGEN/Ikemen terms across the app.",
  );

  wrapper.append(toggle, hint);
  root.appendChild(wrapper);

  // `wuik-change` fires once per user toggle, never for the programmatic
  // update below.
  toggle.addEventListener("wuik-change", (event) => {
    setBeginnerMode(
      (event as CustomEvent<{ checked: boolean }>).detail.checked,
    );
  });

  currentUnsubscribeBeginnerModeChange = onBeginnerModeChange(() => {
    toggle.checked = isBeginnerMode();
  });

  currentUnsubscribeLocaleChange = onLocaleChange(() => {
    toggle.setAttribute(
      "label",
      t("preferences.beginnerModeLabel", "Beginner mode"),
    );
    hint.textContent = t(
      "preferences.beginnerModeHint",
      "Show explanations for MUGEN/Ikemen terms across the app.",
    );
  });
}
