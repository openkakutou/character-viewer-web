import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { initAppI18n } from "../i18n/i18n.ts";
import { applyInitialTheme, createThemeToggle } from "./theme-toggle.ts";

beforeAll(async () => {
  await initAppI18n();
});

afterEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  vi.unstubAllGlobals();
});

function stubSystemPrefersLight(light: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: light && query === "(prefers-color-scheme: light)",
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function currentTheme(): string | null {
  return document.documentElement.getAttribute("data-theme");
}

describe("theme", () => {
  it("follows the system's light preference when nothing was chosen before", () => {
    stubSystemPrefersLight(true);
    applyInitialTheme();
    expect(currentTheme()).toBe("light");
  });

  it("is dark when the system does not ask for light", () => {
    stubSystemPrefersLight(false);
    applyInitialTheme();
    expect(currentTheme()).toBe("dark");
  });

  it("switches to light on a click and back to dark on the next", () => {
    stubSystemPrefersLight(false);
    applyInitialTheme();
    const toggle = createThemeToggle();
    toggle.element.click();
    expect(currentTheme()).toBe("light");
    toggle.element.click();
    expect(currentTheme()).toBe("dark");
    toggle.destroy();
  });

  it("remembers the choice for the next visit, whatever the system says then", () => {
    stubSystemPrefersLight(false);
    applyInitialTheme();
    const toggle = createThemeToggle();
    toggle.element.click();
    toggle.destroy();

    document.documentElement.removeAttribute("data-theme");
    stubSystemPrefersLight(false);
    applyInitialTheme();

    expect(currentTheme()).toBe("light");
  });

  it("lets a remembered dark choice win over a light system", () => {
    stubSystemPrefersLight(true);
    window.localStorage.setItem("character-viewer-web-theme-choice", "dark");
    applyInitialTheme();
    expect(currentTheme()).toBe("dark");
  });

  it("ignores a remembered value that is neither light nor dark", () => {
    stubSystemPrefersLight(true);
    window.localStorage.setItem("character-viewer-web-theme-choice", "blue");
    applyInitialTheme();
    expect(currentTheme()).toBe("light");
  });

  it("names the theme it will switch to, in English", () => {
    stubSystemPrefersLight(false);
    applyInitialTheme();
    const toggle = createThemeToggle();
    expect(toggle.element.textContent).toBe("Switch to light mode");
    toggle.element.click();
    expect(toggle.element.textContent).toBe("Switch to dark mode");
    toggle.destroy();
  });

  it("keeps working when the storage is blocked: the switch still applies, only the memory is lost", () => {
    stubSystemPrefersLight(false);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    applyInitialTheme();
    const toggle = createThemeToggle();
    toggle.element.click();
    expect(currentTheme()).toBe("light");
    toggle.destroy();
    vi.restoreAllMocks();
  });
});
