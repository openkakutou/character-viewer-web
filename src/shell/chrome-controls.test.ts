import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { getI18n, initAppI18n } from "../i18n/i18n.ts";
import {
  THEME_STORAGE_KEY,
  createLocaleSwitcher,
  createThemeSwitch,
} from "./chrome-controls.ts";

beforeAll(async () => {
  await initAppI18n();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

type Listener = (event: { matches: boolean }) => void;

function stubNarrow(initial: boolean): {
  listeners: Listener[];
  query: () => string;
} {
  const state = { listeners: [] as Listener[], asked: "" };
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => {
      state.asked = query;
      return {
        matches: initial,
        addEventListener: (_type: string, listener: Listener) => {
          state.listeners.push(listener);
        },
        removeEventListener: (_type: string, listener: Listener) => {
          state.listeners = state.listeners.filter(
            (entry) => entry !== listener,
          );
        },
      };
    }),
  );
  return {
    get listeners() {
      return state.listeners;
    },
    query: () => state.asked,
  };
}

describe("createThemeSwitch", () => {
  it("is the kit's theme switch, remembering the choice under this app's own key", () => {
    const control = createThemeSwitch();
    expect(control.element.tagName.toLowerCase()).toBe("wuik-theme-switch");
    expect(control.element.getAttribute("storage-key")).toBe(THEME_STORAGE_KEY);
    expect(THEME_STORAGE_KEY).toBe("character-viewer-web-theme-choice");
    control.destroy();
  });

  it("shows its short form on a viewport as narrow as a phone, and the full one on a wide one", () => {
    const narrow = stubNarrow(true);
    const control = createThemeSwitch();
    expect(narrow.query()).toBe("(max-width: 640px)");
    expect(control.element.hasAttribute("compact")).toBe(true);

    for (const listener of narrow.listeners) listener({ matches: false });
    expect(control.element.hasAttribute("compact")).toBe(false);
    for (const listener of narrow.listeners) listener({ matches: true });
    expect(control.element.hasAttribute("compact")).toBe(true);
    control.destroy();
  });

  it("stops following the viewport once destroyed", () => {
    const narrow = stubNarrow(false);
    const control = createThemeSwitch();
    expect(narrow.listeners).toHaveLength(1);
    control.destroy();
    expect(narrow.listeners).toHaveLength(0);
  });

  it("stays wide where the browser has no matchMedia", () => {
    const control = createThemeSwitch();
    expect(control.element.hasAttribute("compact")).toBe(false);
    control.destroy();
  });
});

describe("createLocaleSwitcher", () => {
  it("is the kit's locale switcher, given the app's i18n instance", () => {
    const control = createLocaleSwitcher();
    expect(control.element.tagName.toLowerCase()).toBe("wuik-locale-switcher");
    expect((control.element as unknown as { i18n: unknown }).i18n).toBe(
      getI18n(),
    );
    control.destroy();
  });

  it("sets no label of its own: the kit names it in the language it follows", () => {
    const control = createLocaleSwitcher();
    expect(control.element.hasAttribute("label")).toBe(false);
    control.destroy();
  });
});
