// The two controls of the page's chrome, on the launch screen and in the
// workspace toolbar alike: the language and the theme.
import type { WuikLocaleSwitcherElement } from "@openkakutou/web-ui-kit";
import { getI18n, onLocaleChange, t } from "../i18n/i18n.ts";

/** The key the theme choice is remembered under (the kit's theme controller and switch both take it). */
export const THEME_STORAGE_KEY = "character-viewer-web-theme-choice";

// The kit's own `<wuik-app-shell>` restacks at this width, and the toolbar
// shortens its labels at the same point (a media query cannot read a token).
const NARROW_VIEWPORT_QUERY = "(max-width: 640px)";

export interface ChromeControl {
  element: HTMLElement;
  destroy(): void;
}

/**
 * The kit's theme switch, short ("Light", "Dark") on a viewport as narrow as a
 * phone, where the toolbar has no room for its full name. It keeps that name
 * for assistive technology.
 */
export function createThemeSwitch(): ChromeControl {
  const element = document.createElement("wuik-theme-switch");
  element.setAttribute("storage-key", THEME_STORAGE_KEY);

  if (typeof window.matchMedia !== "function") {
    return { element, destroy() {} };
  }
  const query = window.matchMedia(NARROW_VIEWPORT_QUERY);
  const apply = (narrow: boolean): void => {
    element.toggleAttribute("compact", narrow);
  };
  const onChange = (event: { matches: boolean }): void => apply(event.matches);
  apply(query.matches);
  query.addEventListener("change", onChange);
  return {
    element,
    destroy() {
      query.removeEventListener("change", onChange);
    },
  };
}

/** The kit's locale switcher, on this app's i18n instance, its label following the language. */
export function createLocaleSwitcher(): ChromeControl {
  const element = document.createElement(
    "wuik-locale-switcher",
  ) as unknown as WuikLocaleSwitcherElement;
  element.className = "locale-switcher";
  element.i18n = getI18n();
  const paint = (): void => {
    element.setAttribute("label", t("app.languageLabel", "Language"));
  };
  paint();
  const stop = onLocaleChange(paint);
  return { element, destroy: stop };
}
