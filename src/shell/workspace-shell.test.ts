// Tests for the persistent workspace shell (backlog item 020): toolbar +
// vertical sidebar section list (built on `<wuik-tabs orientation="vertical">`,
// see .vibe/decisions/011-workspace-shell-tabs-composition-and-section-switch-detection.md)
// + exactly one section visible at a time in main, with per-section state
// preserved across switches and the Animation section auto-pausing when
// navigated away from.
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Registers the `wuik-*` custom elements — normally done once by `main.ts`
// (the app's composition root) before any of these render functions ever
// run; this test exercises `<wuik-tabs>`'s real shadow-DOM tab-button
// behavior directly, so it needs that registration itself.
import "@openkakutou/web-ui-kit";
import { initAppI18n } from "../i18n/i18n.ts";
import { resetPreferencesForTests } from "../preferences/preferences.ts";
import {
  loadCharacter,
  resetWasmBridgeForTests,
  resolveSpritePixels,
} from "../wasm/bridge.ts";
import type { WasmBridgeOptions } from "../wasm/bridge.ts";
import type { CharacterData } from "../wasm/types.ts";
import { renderWorkspaceShell } from "./workspace-shell.ts";

/** Plays the part of the Preferences popup's `<wuik-switch>` inner checkbox: sets its state, then fires the `wuik-change` event a user toggle produces. */
function userFlipsBeginnerMode(root: HTMLElement, checked: boolean): void {
  const toggle = root.querySelector<HTMLElement & { checked: boolean }>(
    "wuik-switch",
  );
  if (!toggle) throw new Error("beginner mode switch not found");
  toggle.checked = checked;
  toggle.dispatchEvent(
    new CustomEvent("wuik-change", {
      detail: { checked, indeterminate: false },
      bubbles: true,
    }),
  );
}

/** Clicks the real button inside a `<wuik-list-row>`'s shadow DOM, the way a user does. */
function clickRow(row: HTMLElement | null | undefined): void {
  row?.shadowRoot?.querySelector("button")?.click();
}

/** How long to wait for the real module to load and read a character: more than `vi.waitFor`'s second, for a busy machine. */
const LOADING = { timeout: 15_000 };

// A shell opens what the address names: no test leaves one behind for the next.
beforeEach(() => {
  window.history.replaceState(null, "", "/");
});

function character(): CharacterData {
  return {
    name: "Ryu",
    animations: [
      {
        number: 0,
        frames: [
          {
            group: 0,
            image: 0,
            x: 0,
            y: 0,
            time: 3,
            flip: "",
            blend: "",
            clsn1: [],
            clsn2: [],
          },
          {
            group: 0,
            image: 1,
            x: 0,
            y: 0,
            time: 3,
            flip: "",
            blend: "",
            clsn1: [],
            clsn2: [],
          },
        ],
        loopStart: 0,
      },
    ],
    sprites: [
      {
        index: 0,
        sprites: [
          {
            group: 0,
            image: 0,
            width: 20,
            height: 20,
            axisX: 0,
            axisY: 0,
            palette: 0,
          },
          {
            group: 0,
            image: 1,
            width: 20,
            height: 20,
            axisX: 0,
            axisY: 0,
            palette: 0,
          },
        ],
      },
    ],
    stateDefs: [
      {
        number: 0,
        type: "S",
        moveType: "I",
        physics: "S",
        anim: 0,
        ctrl: true,
        powerAdd: 0,
        juggle: 0,
        faceP2: false,
        hitDefPersist: false,
        moveHitPersist: false,
        hitCountPersist: false,
        sprPriority: 0,
        headerExprs: {},
        controllers: [],
      },
    ],
    palettes: [],
    author: "",
    spriteFile: "",
    animationFile: "",
    soundFile: "",
    commandFile: "",
    constantsFile: "",
    stateFiles: [],
    commands: {
      remap: {},
      defaults: { time: 0, bufferTime: 0 },
      commands: [],
      states: [],
    },
  };
}

const sheet = -1;

/**
 * Finds the Nth (0-indexed) real `role="tab"` button rendered by
 * `<wuik-tabs>`'s shadow DOM — the only way to trigger a real, user-shaped
 * section switch instead of reaching past the component's own selection
 * logic. `<wuik-tabs>` builds its tab buttons from a `slotchange` event
 * that (under jsdom, same as `web-ui-kit`'s own test suite) is not
 * necessarily flushed synchronously, so fake timers are advanced first to
 * flush it.
 */
async function tabButton(
  root: HTMLElement,
  index: number,
): Promise<HTMLButtonElement> {
  await vi.advanceTimersByTimeAsync(0);
  const tabs = root.querySelector("wuik-tabs");
  const button =
    tabs?.shadowRoot?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[
      index
    ];
  if (!button) throw new Error(`tab button ${index} not found`);
  return button;
}

describe("renderWorkspaceShell", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("mounts a wuik-app-shell toolbar with the app title/version and the character's name", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);

    const shell = root.querySelector("wuik-app-shell");
    expect(shell).not.toBeNull();
    const toolbar = shell?.querySelector('[slot="toolbar"]');
    expect(toolbar?.tagName.toLowerCase()).toBe("wuik-toolbar");
    expect(toolbar?.textContent).toContain("v0.1.0");
    expect(toolbar?.textContent).toContain("Ryu");
  });

  it("shows the full character name with a title attribute, so a long name truncated by the layout stays readable", () => {
    const root = document.createElement("div");
    const longName =
      "Kung Fu Man the Extraordinarily Long Named Fighter of the Eastern Mountains";
    renderWorkspaceShell(
      root,
      "0.1.0",
      { ...character(), name: longName },
      sheet,
    );

    const name = root.querySelector<HTMLElement>(
      ".workspace-shell__character-name",
    );
    expect(name?.textContent).toBe(longName);
    expect(name?.title).toBe(longName);
  });

  it("keeps the app title and its version in separate elements, so the version can drop out of a narrow toolbar", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);

    expect(root.querySelector(".app-title")?.textContent).toBe(
      "Character Viewer",
    );
    expect(root.querySelector(".app-version")?.textContent).toBe("v0.1.0");
  });

  it("names the icon-only Preferences button through a wuik-tooltip, not only a visually hidden label", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);

    const button = root.querySelector('[data-action="preferences"]');
    const tooltip = button?.closest("wuik-tooltip");
    expect(tooltip?.getAttribute("text")).toBe("Preferences");
  });

  it("makes the Preferences button the kit's icon button, named by aria-label", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);

    const button = root.querySelector('[data-action="preferences"]');
    expect(button?.hasAttribute("icon")).toBe(true);
    expect(button?.getAttribute("aria-label")).toBe("Preferences");
    expect(button?.querySelector(".visually-hidden")).toBeNull();
  });

  it("leaves the app-shell's named sidebar slot empty (the section list is composed inside the vertical wuik-tabs unit in main — see decision 011)", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);

    expect(root.querySelector('[slot="sidebar"]')).toBeNull();
  });

  it("builds a vertical wuik-tabs sidebar with exactly the 8 in-scope sections, in order", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);

    const tabs = root.querySelector("wuik-tabs");
    expect(tabs?.getAttribute("orientation")).toBe("vertical");
    const panels = Array.from(root.querySelectorAll("wuik-tab-panel"));
    expect(panels.map((panel) => panel.getAttribute("label"))).toEqual([
      "Characteristics",
      "Palette",
      "Sprites",
      "Animation",
      "In-game preview",
      "Commands",
      "Sounds",
      "Checks",
    ]);
  });

  it("mounts the Sounds section, which says a character with no sound file has none", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);

    expect(root.querySelector(".sound-browser")).not.toBeNull();
    expect(root.querySelector(".sound-browser__notice")?.textContent).toBe(
      "This character has no sound file.",
    );
  });

  it("opens a state named in the Animation section in the Commands section, and Back returns to the link", async () => {
    const root = document.createElement("div");
    document.body.append(root);
    window.history.replaceState(null, "", "/");
    const withState = character();
    const first = withState.stateDefs[0];
    if (first === undefined) throw new Error("no state in the fixture");
    first.controllers = [
      { type: "ChangeAnim", triggers: [], parameters: { value: "0" } },
    ];
    renderWorkspaceShell(root, "0.1.0", withState, sheet);
    await vi.advanceTimersByTimeAsync(0);
    const tabs = root.querySelector("wuik-tabs") as HTMLElement & {
      selectedIndex: number;
    };
    (await tabButton(root, 3)).click();
    expect(window.location.hash).toBe("#animation");

    const link = root.querySelector<HTMLElement>(
      '.animation-player__states a[href="#commands/0"]',
    );
    expect(link).not.toBeNull();
    link?.click();
    expect(tabs.selectedIndex).toBe(5);
    expect(window.location.hash).toBe("#commands/0");
    expect(
      root.querySelector(".command-list__trigger")?.hasAttribute("selected"),
    ).toBe(true);

    window.history.back();
    await vi.advanceTimersByTimeAsync(100);
    expect(tabs.selectedIndex).toBe(3);
    expect(window.location.hash).toBe("#animation");
    expect(document.activeElement).toBe(link);
    root.remove();
    window.history.replaceState(null, "", "/");
  });

  it("lands on Characteristics by default, builds only it and the Sounds list, and builds each other section the first time it is opened", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    try {
      renderWorkspaceShell(root, "0.1.0", character(), sheet);

      expect(root.querySelector(".characteristics-panel")).not.toBeNull();
      for (const unbuilt of [
        ".sprite-browser",
        ".animation-player",
        ".animation-triggers",
        ".command-list",
        ".checks",
      ]) {
        expect(root.querySelector(unbuilt), unbuilt).toBeNull();
      }
      const panels = Array.from(
        root.querySelectorAll<HTMLElement>("wuik-tab-panel"),
      );
      expect(panels[0].hidden).toBe(false);

      // The palette page is built at once, so that its default reaches the others.
      expect(root.querySelector(".palette-picker")).not.toBeNull();

      const opened: [number, string][] = [
        [2, ".sprite-browser"],
        [3, ".animation-player"],
        [4, ".animation-triggers"],
        [5, ".command-list"],
        [7, ".checks"],
      ];
      for (const [index, selector] of opened) {
        (await tabButton(root, index)).click();
        await vi.advanceTimersByTimeAsync(0);
        expect(root.querySelector(selector), selector).not.toBeNull();
      }
    } finally {
      root.remove();
    }
  });

  it("builds a section once: coming back to it keeps what it built", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    try {
      renderWorkspaceShell(root, "0.1.0", character(), sheet);
      (await tabButton(root, 3)).click();
      await vi.advanceTimersByTimeAsync(0);
      const built = root.querySelector(".animation-player");
      (await tabButton(root, 0)).click();
      (await tabButton(root, 3)).click();
      await vi.advanceTimersByTimeAsync(0);
      expect(root.querySelector(".animation-player")).toBe(built);
    } finally {
      root.remove();
    }
  });

  it("opens an animation named in the address without the person having opened Animation first, and the links can tell what exists before any section is built", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    try {
      window.location.hash = "#animation/0";
      renderWorkspaceShell(root, "0.1.0", character(), sheet);
      await vi.advanceTimersByTimeAsync(10);
      expect(root.querySelector(".animation-player")).not.toBeNull();
      expect(
        root.querySelector<HTMLElement>("wuik-tab-panel:nth-of-type(4)")
          ?.hidden,
      ).toBe(false);
    } finally {
      window.location.hash = "";
      root.remove();
    }
  });

  it("preserves a section's own state (an expanded sprite group) when navigating away and back", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    try {
      renderWorkspaceShell(root, "0.1.0", character(), sheet);

      (await tabButton(root, 2)).click(); // Sprites
      await vi.waitFor(() =>
        expect(
          root
            .querySelector("wuik-tabs")
            ?.shadowRoot?.querySelector('[aria-selected="true"]')?.textContent,
        ).toBe("Sprites"),
      );

      const groupToggle = root.querySelector<HTMLElement>(
        ".sprite-browser__group-toggle",
      );
      clickRow(groupToggle);
      expect(groupToggle?.hasAttribute("expanded")).toBe(true);

      (await tabButton(root, 0)).click(); // Characteristics
      (await tabButton(root, 2)).click(); // back to Sprites

      expect(
        root
          .querySelector(".sprite-browser__group-toggle")
          ?.hasAttribute("expanded"),
      ).toBe(true);
    } finally {
      root.remove();
    }
  });

  it("does not destroy or re-render a section's DOM when switching away from it", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    try {
      renderWorkspaceShell(root, "0.1.0", character(), sheet);

      const characteristicsPanel = root.querySelector(".characteristics-panel");
      (await tabButton(root, 1)).click(); // Palette
      (await tabButton(root, 0)).click(); // back to Characteristics

      expect(root.querySelector(".characteristics-panel")).toBe(
        characteristicsPanel,
      );
    } finally {
      root.remove();
    }
  });

  it("pauses Animation playback when the user navigates to a different section, without resuming it automatically on return", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    try {
      renderWorkspaceShell(root, "0.1.0", character(), sheet);

      (await tabButton(root, 3)).click(); // Animation
      await vi.waitFor(() =>
        expect(root.querySelector(".animation-player")).not.toBeNull(),
      );

      const playButton = root.querySelector<HTMLElement>(
        ".animation-player__play-pause",
      );
      playButton?.click();
      expect(playButton?.hasAttribute("pressed")).toBe(true);

      (await tabButton(root, 0)).click(); // Characteristics — navigate away while playing
      await vi.waitFor(() =>
        expect(playButton?.hasAttribute("pressed")).toBe(false),
      );
      expect(playButton?.textContent).toContain("Play");

      // Advancing time after leaving must not silently resume playback.
      await vi.advanceTimersByTimeAsync(1000);
      expect(playButton?.hasAttribute("pressed")).toBe(false);
    } finally {
      root.remove();
    }
  });

  it("pauses In-game preview playback when the user navigates to a different section, without resuming it automatically on return", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    try {
      renderWorkspaceShell(root, "0.1.0", character(), sheet);

      (await tabButton(root, 4)).click(); // In-game preview
      await vi.waitFor(() =>
        expect(root.querySelector(".animation-triggers")).not.toBeNull(),
      );

      const triggerButton = root.querySelector<HTMLElement>(
        ".animation-triggers__trigger",
      );
      triggerButton?.click();
      expect(triggerButton?.hasAttribute("selected")).toBe(true);

      (await tabButton(root, 0)).click(); // Characteristics — navigate away while playing
      await vi.waitFor(() =>
        expect(triggerButton?.hasAttribute("selected")).toBe(false),
      );

      // Advancing time after leaving must not silently resume playback.
      await vi.advanceTimersByTimeAsync(1000);
      expect(triggerButton?.hasAttribute("selected")).toBe(false);
    } finally {
      root.remove();
    }
  });

  it("pauses Commands playback when the user navigates to a different section, without resuming it automatically on return", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    try {
      renderWorkspaceShell(root, "0.1.0", character(), sheet);

      (await tabButton(root, 5)).click(); // Commands
      await vi.waitFor(() =>
        expect(root.querySelector(".command-list")).not.toBeNull(),
      );

      const triggerButton = root.querySelector<HTMLButtonElement>(
        ".command-list__trigger",
      );
      triggerButton?.click();
      await vi.waitFor(() =>
        expect(triggerButton?.hasAttribute("selected")).toBe(true),
      );

      (await tabButton(root, 0)).click(); // Characteristics — navigate away while playing
      await vi.waitFor(() =>
        expect(triggerButton?.hasAttribute("selected")).toBe(false),
      );

      // Advancing time after leaving must not silently resume playback.
      await vi.advanceTimersByTimeAsync(1000);
      expect(triggerButton?.hasAttribute("selected")).toBe(false);
    } finally {
      root.remove();
    }
  });

  it("moves focus to Characteristics' own heading once the shell first mounts", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    try {
      renderWorkspaceShell(root, "0.1.0", character(), sheet);
      const header = document.activeElement;
      expect(header?.tagName.toLowerCase()).toBe("wuik-section-header");
      expect(header?.getAttribute("heading")).toBe("Ryu");
      expect(header?.shadowRoot?.activeElement?.getAttribute("role")).toBe(
        "heading",
      );
    } finally {
      root.remove();
    }
  });

  it("moves focus to the newly visible section's own heading when switching sections", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    try {
      renderWorkspaceShell(root, "0.1.0", character(), sheet);

      (await tabButton(root, 2)).click(); // Sprites
      await vi.waitFor(() =>
        expect(document.activeElement?.getAttribute("heading")).toBe(
          "Sprites (2)",
        ),
      );
      expect(document.activeElement?.tagName.toLowerCase()).toBe(
        "wuik-section-header",
      );
    } finally {
      root.remove();
    }
  });

  it("gives the palette page the folder's files, so a palette file the character names can be applied", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const file = new File([new Uint8Array(768)], "ryu1.act");
    renderWorkspaceShell(
      root,
      "0.1.0",
      { ...character(), palettes: ["colors/ryu1.act"] },
      sheet,
      { folderFiles: [{ file, relativePath: "ryu/colors/ryu1.act" }] },
    );
    (await tabButton(root, 1)).click();
    await vi.advanceTimersByTimeAsync(0);

    const button = root.querySelector(
      ".palette-picker__referenced-name wuik-button",
    );
    expect(button?.hasAttribute("disabled")).toBe(false);
  });

  it("keeps focus on the section list when arrow keys move between sections, so the arrows can be pressed again", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    try {
      renderWorkspaceShell(root, "0.1.0", character(), sheet);
      const first = await tabButton(root, 0);
      first.focus();

      first.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          bubbles: true,
          composed: true,
        }),
      );
      await vi.advanceTimersByTimeAsync(0);

      const tabs = root.querySelector("wuik-tabs");
      expect(tabs?.shadowRoot?.activeElement?.textContent).toBe("Palette");
      expect(document.activeElement?.tagName.toLowerCase()).toBe("wuik-tabs");
      expect(
        root.querySelectorAll<HTMLElement>("wuik-tab-panel")[1].hidden,
      ).toBe(false);
    } finally {
      root.remove();
    }
  });

  it("moves focus to the section's heading when its entry is activated with Enter, Space or a click, even if it is already selected", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    try {
      renderWorkspaceShell(root, "0.1.0", character(), sheet);
      const first = await tabButton(root, 0);
      first.focus();
      first.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          bubbles: true,
          composed: true,
        }),
      );
      await vi.advanceTimersByTimeAsync(0);

      const palette = await tabButton(root, 1);
      palette.click(); // what Enter or Space does on a focused button

      const header = document.activeElement;
      expect(header?.tagName.toLowerCase()).toBe("wuik-section-header");
      expect(header?.getAttribute("heading")).toBe("Palette");
    } finally {
      root.remove();
    }
  });

  it("does not steal focus when the click lands inside a section's own content", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    try {
      renderWorkspaceShell(root, "0.1.0", character(), sheet);
      const content = root.querySelector<HTMLElement>(
        ".characteristics-panel__states",
      );
      const button = document.createElement("button");
      content?.appendChild(button);
      button.focus();

      button.click();

      expect(document.activeElement).toBe(button);
    } finally {
      root.remove();
    }
  });

  it("replaces all previous content on repeated renders instead of appending", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);
    renderWorkspaceShell(root, "0.2.0", character(), sheet);

    expect(root.querySelectorAll("wuik-app-shell")).toHaveLength(1);
    expect(root.querySelectorAll("wuik-tabs")).toHaveLength(1);
  });

  it("opens the Preferences popup showing the Beginner mode toggle, off by default", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);

    const dialog = root.querySelector<HTMLElement>(
      ".workspace-shell__preferences-dialog",
    );
    expect(dialog?.hasAttribute("open")).toBe(false);

    root
      .querySelector<HTMLElement>('[data-action="preferences"]')
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(dialog?.hasAttribute("open")).toBe(true);
    const toggle = dialog?.querySelector("wuik-switch");
    expect(toggle?.hasAttribute("checked")).toBe(false);
    expect(toggle?.getAttribute("label")).toBe("Beginner mode");
  });

  describe("Beginner-mode tooltips (backlog item 022)", () => {
    afterEach(() => {
      resetPreferencesForTests();
    });

    it("shows an info icon next to the States heading only once beginner mode is turned on", async () => {
      const root = document.createElement("div");
      document.body.appendChild(root);
      try {
        renderWorkspaceShell(root, "0.1.0", character(), sheet);

        expect(
          root.querySelector<HTMLElement>(
            ".characteristics-panel__states .info-tooltip",
          )?.hidden,
        ).toBe(true);

        root
          .querySelector<HTMLElement>('[data-action="preferences"]')
          ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        userFlipsBeginnerMode(root, true);

        const tooltip = root.querySelector<HTMLElement>(
          ".characteristics-panel__states .info-tooltip",
        );
        expect(tooltip).not.toBeNull();
        expect(tooltip?.hidden).toBe(false);
      } finally {
        root.remove();
      }
    });

    it("hides every info icon across sections again when beginner mode is turned back off", async () => {
      const root = document.createElement("div");
      document.body.appendChild(root);
      try {
        renderWorkspaceShell(root, "0.1.0", character(), sheet);

        root
          .querySelector<HTMLElement>('[data-action="preferences"]')
          ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        userFlipsBeginnerMode(root, true);
        userFlipsBeginnerMode(root, false);

        const tooltips = root.querySelectorAll<HTMLElement>(".info-tooltip");
        expect(tooltips.length).toBeGreaterThan(0);
        for (const tooltip of tooltips) {
          expect(tooltip.hidden).toBe(true);
        }
      } finally {
        root.remove();
      }
    });

    it("keeps beginner mode's info icons visible for the new character after a character switch", async () => {
      const root = document.createElement("div");
      document.body.appendChild(root);
      try {
        renderWorkspaceShell(root, "0.1.0", character(), sheet);

        root
          .querySelector<HTMLElement>('[data-action="preferences"]')
          ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        userFlipsBeginnerMode(root, true);

        renderWorkspaceShell(root, "0.1.0", character(), sheet); // re-render, as a character switch would

        const tooltip = root.querySelector<HTMLElement>(
          ".characteristics-panel__states .info-tooltip",
        );
        expect(tooltip?.hidden).toBe(false);
      } finally {
        root.remove();
      }
    });
  });

  it("renders a locale switcher in the toolbar, labelled for accessibility", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);

    const switcher = root.querySelector("wuik-locale-switcher");
    expect(switcher).not.toBeNull();
    expect(root.querySelector('[slot="toolbar"]')?.contains(switcher)).toBe(
      true,
    );
  });

  it("renders the kit's theme switch in the toolbar, which changes the page's theme and remembers it", () => {
    const root = document.createElement("div");
    document.body.append(root);
    renderWorkspaceShell(root, "0.1.0", character(), sheet);

    const themeSwitch = root.querySelector<HTMLElement>(
      '[slot="toolbar"] wuik-theme-switch',
    );
    expect(themeSwitch?.getAttribute("storage-key")).toBe(
      "character-viewer-web-theme-choice",
    );
    document.documentElement.setAttribute("data-theme", "dark");
    themeSwitch?.shadowRoot
      ?.querySelector("wuik-button")
      ?.shadowRoot?.querySelector("button")
      ?.click();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(
      window.localStorage.getItem("character-viewer-web-theme-choice"),
    ).toBe("light");
    document.documentElement.removeAttribute("data-theme");
    window.localStorage.clear();
    root.remove();
  });

  describe("live locale switching", () => {
    afterEach(async () => {
      window.localStorage.clear();
    });

    it("retranslates the sidebar section labels and the locale switcher's own label when the locale changes, preserving the current selection and every section's own mounted state", async () => {
      const instance = await initAppI18n();
      await instance.changeLanguage("en");
      const root = document.createElement("div");
      document.body.appendChild(root);
      try {
        renderWorkspaceShell(root, "0.1.0", character(), sheet);

        (await tabButton(root, 2)).click(); // Sprites
        await vi.waitFor(() =>
          expect(
            root
              .querySelector("wuik-tabs")
              ?.shadowRoot?.querySelector('[aria-selected="true"]')
              ?.textContent,
          ).toBe("Sprites"),
        );
        const groupToggle = root.querySelector<HTMLElement>(
          ".sprite-browser__group-toggle",
        );
        clickRow(groupToggle);
        expect(groupToggle?.hasAttribute("expanded")).toBe(true);

        await instance.changeLanguage("fr");

        await vi.waitFor(() => {
          expect(
            root.querySelector("wuik-tab-panel")?.getAttribute("label"),
          ).toBe("Caractéristiques");
        });
        const tabs = root.querySelector("wuik-tabs");
        const tabTexts = Array.from(
          tabs?.shadowRoot?.querySelectorAll('[role="tab"]') ?? [],
        ).map((el) => el.textContent);
        expect(tabTexts).toEqual([
          "Caractéristiques",
          "Palette",
          "Sprites",
          "Animation",
          "Aperçu en jeu",
          "Commandes",
          "Sons",
          "Vérifications",
        ]);
        expect(
          Array.from(root.querySelectorAll("wuik-tab-panel")).map((panel) =>
            panel.getAttribute("label"),
          ),
        ).toEqual([
          "Caractéristiques",
          "Palette",
          "Sprites",
          "Animation",
          "Aperçu en jeu",
          "Commandes",
          "Sons",
          "Vérifications",
        ]);
        // The Sprites tab is still the selected one, and its own expanded
        // group survived the retranslation untouched.
        expect(
          tabs?.shadowRoot?.querySelector('[aria-selected="true"]')
            ?.textContent,
        ).toBe("Sprites");
        expect(
          root
            .querySelector(".sprite-browser__group-toggle")
            ?.hasAttribute("expanded"),
        ).toBe(true);

        await instance.changeLanguage("en");
      } finally {
        root.remove();
      }
    });
  });
});

/**
 * Tests for the "Load character…" popup (backlog item 021): a toolbar
 * button opens a `<wuik-dialog>` hosting the same folder-based
 * `character-file-input-view.ts` widget the launch screen uses, so a
 * different character can be loaded mid-session without tearing down the
 * one already loaded until the new one actually validates. Real timers
 * (not `vi.useFakeTimers()`, unlike the describe block above) — the folder
 * load path goes through real `FileReader`/WASM async work that fake timers
 * would only complicate, matching `character-file-input-view.test.ts`'s own
 * convention.
 */
describe("Load character… popup (backlog item 021)", () => {
  const publicWasmDir = path.resolve(
    import.meta.dirname,
    "..",
    "..",
    "public",
    "wasm",
  );
  const testOptions: WasmBridgeOptions = {
    fetchWasmExecSource: async () =>
      readFileSync(path.join(publicWasmDir, "wasm_exec.js"), "utf-8"),
    fetchWasmBytes: async () =>
      new Uint8Array(readFileSync(path.join(publicWasmDir, "character.wasm"))),
  };
  const testdataDir = path.resolve(
    import.meta.dirname,
    "..",
    "wasm",
    "testdata",
  );

  function fixtureBytes(name: string): Uint8Array {
    return new Uint8Array(readFileSync(path.join(testdataDir, name)));
  }

  function defText(name: string, basename = "ryu"): string {
    return `[Info]\nname = ${name}\n\n[Files]\nsprite = ${basename}.sff\nanim = ${basename}.air\ncns = ${basename}.cns\n`;
  }

  /** Mirrors `character-file-input-view.test.ts`'s own `makeFile` — the
   * `BufferSource` cast works around a `Uint8Array<ArrayBufferLike>` vs
   * `BlobPart`'s stricter `ArrayBufferView<ArrayBuffer>` mismatch in the
   * pinned TypeScript DOM lib. */
  function makeFile(name: string, contents: BlobPart | Uint8Array): File {
    return new File([contents as BufferSource], name);
  }

  function withRelativePath(file: File, relativePath: string): File {
    Object.defineProperty(file, "webkitRelativePath", {
      value: relativePath,
    });
    return file;
  }

  /** A complete, valid folder — a real WASM `loadCharacter` call succeeds. */
  function completeFolderFiles(name: string): File[] {
    return [
      withRelativePath(makeFile("ryu.def", defText(name)), "ryu/ryu.def"),
      withRelativePath(
        makeFile("ryu.air", fixtureBytes("sample.air")),
        "ryu/ryu.air",
      ),
      withRelativePath(
        makeFile("ryu.sff", fixtureBytes("v1-basic.sff")),
        "ryu/ryu.sff",
      ),
      withRelativePath(
        makeFile("ryu.cns", fixtureBytes("sample.cns")),
        "ryu/ryu.cns",
      ),
    ];
  }

  /** Two `.def` candidates — resolves synchronously to "needs-selection", no WASM call. */
  function twoDefCandidateFiles(): File[] {
    return [
      withRelativePath(
        makeFile("one.def", defText("Candidate One")),
        "folder/one.def",
      ),
      withRelativePath(
        makeFile("two.def", defText("Candidate Two")),
        "folder/two.def",
      ),
    ];
  }

  /** A `.def` referencing a `.cns` that isn't in the folder — fails before any WASM call. */
  function folderMissingCns(name: string): File[] {
    return [
      withRelativePath(makeFile("ryu.def", defText(name)), "ryu/ryu.def"),
      withRelativePath(
        makeFile("ryu.air", fixtureBytes("sample.air")),
        "ryu/ryu.air",
      ),
      withRelativePath(
        makeFile("ryu.sff", fixtureBytes("v1-basic.sff")),
        "ryu/ryu.sff",
      ),
    ];
  }

  function character(name = "Ryu"): CharacterData {
    return {
      name,
      animations: [],
      sprites: [
        {
          index: 0,
          sprites: [
            {
              group: 0,
              image: 0,
              width: 20,
              height: 20,
              axisX: 0,
              axisY: 0,
              palette: 0,
            },
          ],
        },
      ],
      stateDefs: [],
      palettes: [],
      author: "",
      spriteFile: "",
      animationFile: "",
      soundFile: "",
      commandFile: "",
      constantsFile: "",
      stateFiles: [],
      commands: {
        remap: {},
        defaults: { time: 0, bufferTime: 0 },
        commands: [],
        states: [],
      },
    };
  }

  const sheet = -1;

  function loadCharacterButton(root: HTMLElement): HTMLElement {
    const button = root.querySelector<HTMLElement>(
      '[data-action="load-character"]',
    );
    if (!button) throw new Error("Load character… button not found");
    return button;
  }

  function dialog(root: HTMLElement): HTMLElement {
    const el = root.querySelector<HTMLElement>(
      ".workspace-shell__load-character-dialog",
    );
    if (!el) throw new Error("dialog not found");
    return el;
  }

  function dialogDropZone(root: HTMLElement): HTMLElement {
    const zone = dialog(root).querySelector<HTMLElement>("wuik-file-drop-zone");
    if (!zone) throw new Error("dialog drop zone not found");
    return zone;
  }

  /** What the drop zone reports once its picker (or a dropped folder) resolves: the files, with each path relative to the folder's parent. */
  function reportFolder(zone: HTMLElement, files: File[]): void {
    zone.dispatchEvent(
      new CustomEvent("wuik-files-selected", {
        detail: { files, paths: files.map((f) => f.webkitRelativePath) },
        bubbles: true,
      }),
    );
  }

  async function pickFolder(root: HTMLElement, files: File[]): Promise<void> {
    reportFolder(dialogDropZone(root), files);
    // Let the (possibly async) folder-load pipeline settle at least one tick.
    await vi.waitFor(() => {
      const stillReading = dialog(root)
        .querySelector('[role="status"]')
        ?.textContent?.toLowerCase()
        .includes("reading");
      if (stillReading) throw new Error("still loading");
    }, LOADING);
  }

  async function realTabButton(
    root: HTMLElement,
    index: number,
  ): Promise<HTMLButtonElement> {
    await vi.waitFor(() => {
      const tabs = root.querySelector("wuik-tabs");
      const button =
        tabs?.shadowRoot?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[
          index
        ];
      if (!button) throw new Error(`tab button ${index} not ready`);
    });
    const tabs = root.querySelector("wuik-tabs");
    return tabs?.shadowRoot?.querySelectorAll<HTMLButtonElement>(
      '[role="tab"]',
    )[index] as HTMLButtonElement;
  }

  function panels(root: HTMLElement): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>("wuik-tab-panel"));
  }

  beforeEach(() => {
    resetWasmBridgeForTests();
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("opens a dialog with an empty folder-input widget, without hiding or resetting the currently loaded character underneath", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    renderWorkspaceShell(root, "0.1.0", character(), sheet, {
      bridgeOptions: testOptions,
    });

    expect(dialog(root).hasAttribute("open")).toBe(false);

    loadCharacterButton(root).click();

    expect(dialog(root).hasAttribute("open")).toBe(true);
    expect(dialogDropZone(root)).not.toBeNull();
    // The underlying workspace is still there, untouched, behind the dialog.
    expect(root.querySelector('[slot="toolbar"]')?.textContent).toContain(
      "Ryu",
    );
    expect(root.querySelector(".characteristics-panel")).not.toBeNull();
  });

  it("replaces the character, resets every section's own state, but keeps the currently active sidebar section selected", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    renderWorkspaceShell(root, "0.1.0", character("Ryu"), sheet, {
      bridgeOptions: testOptions,
    });

    // Switch to Sprites and expand a group — state that must reset.
    (await realTabButton(root, 2)).click();
    await vi.waitFor(() =>
      expect(
        root
          .querySelector("wuik-tabs")
          ?.shadowRoot?.querySelector('[aria-selected="true"]')?.textContent,
      ).toBe("Sprites"),
    );
    clickRow(root.querySelector<HTMLElement>(".sprite-browser__group-toggle"));
    expect(
      root
        .querySelector(".sprite-browser__group-toggle")
        ?.hasAttribute("expanded"),
    ).toBe(true);

    loadCharacterButton(root).click();
    await pickFolder(root, completeFolderFiles("Switched Character"));

    await vi.waitFor(() =>
      expect(dialog(root).hasAttribute("open")).toBe(false),
    );

    expect(root.querySelector('[slot="toolbar"]')?.textContent).toContain(
      "Switched Character",
    );

    // Sprites is still the selected sidebar section...
    const sectionPanels = panels(root);
    expect(sectionPanels[2].hidden).toBe(false);
    expect(sectionPanels[0].hidden).toBe(true);

    // ...but its own state (the expanded group) has been rebuilt fresh —
    // the sprite browser now reflects the newly loaded character's own
    // sprite sheet, collapsed by default rather than reusing the old one's
    // expanded state.
    expect(
      root
        .querySelector(".sprite-browser__group-toggle")
        ?.hasAttribute("expanded"),
    ).toBe(false);
  });

  it("closing the dialog without completing a load discards the in-progress widget, leaving the original character untouched, and shows a fresh widget next time it opens", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    renderWorkspaceShell(root, "0.1.0", character("Ryu"), sheet, {
      bridgeOptions: testOptions,
    });

    loadCharacterButton(root).click();
    reportFolder(dialogDropZone(root), twoDefCandidateFiles());
    await vi.waitFor(() =>
      expect(dialog(root).querySelector("wuik-radio-group")).not.toBeNull(),
    );

    // Close without completing (Esc, per <wuik-dialog>'s own contract).
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(dialog(root).hasAttribute("open")).toBe(false);

    // The original character is untouched.
    expect(root.querySelector('[slot="toolbar"]')?.textContent).toContain(
      "Ryu",
    );

    // Reopening shows a fresh, empty widget — not the leftover candidate picker.
    loadCharacterButton(root).click();
    expect(dialog(root).querySelector("wuik-radio-group")).toBeNull();
    expect(dialog(root).querySelector('[role="status"]')?.textContent).toBe("");
  });

  it("ignores a load that only succeeds after the dialog was already closed, never swapping the character out from under the user", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    renderWorkspaceShell(root, "0.1.0", character("Ryu"), sheet, {
      bridgeOptions: testOptions,
    });

    loadCharacterButton(root).click();
    const lateSuccessFiles = completeFolderFiles("Late Success Character");
    // Dispatch the (async) folder load, then close the dialog in the very
    // same tick — before the FileReader/WASM pipeline has any chance to
    // resolve — simulating a user who dismisses the popup while a pick is
    // still being validated.
    reportFolder(dialogDropZone(root), lateSuccessFiles);
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(dialog(root).hasAttribute("open")).toBe(false);

    // Give the real WASM pipeline plenty of time to actually finish.
    await new Promise((resolve) => setTimeout(resolve, 500));

    // The late success must have been ignored entirely — the *displayed*
    // character name (not the now-orphaned dialog widget's own leftover
    // status text) is what actually matters here.
    expect(dialog(root).hasAttribute("open")).toBe(false);
    expect(
      root.querySelector(".workspace-shell__character-name")?.textContent,
    ).toBe("Ryu");
  });

  describe("the sprite sheets kept in the module", () => {
    const encoded = (text: string): Uint8Array =>
      new Uint8Array(new TextEncoder().encode(text));
    const read = (name: string): Uint8Array =>
      new Uint8Array(
        readFileSync(
          path.resolve(import.meta.dirname, "../wasm/testdata", name),
        ),
      );

    async function shellOnRealCharacter() {
      const loaded = await loadCharacter(
        encoded("[Info]\nname = First\n"),
        read("sample.air"),
        read("v1-basic.sff"),
        read("sample.cns"),
        null,
        null,
        testOptions,
      );
      if (!loaded.ok) throw new Error(loaded.error);
      const root = document.createElement("div");
      document.body.appendChild(root);
      renderWorkspaceShell(root, "0.1.0", loaded.character, loaded.sheet, {
        bridgeOptions: testOptions,
      });
      return { root, sheet: loaded.sheet };
    }

    async function isOpen(sheetAsked: number): Promise<boolean> {
      const [sprite] = await resolveSpritePixels(sheetAsked, [[0, 0]], null);
      return sprite?.ok ?? false;
    }

    it("frees the sheet of the character replaced, and keeps the new one's", async () => {
      const { root, sheet: first } = await shellOnRealCharacter();
      expect(await isOpen(first)).toBe(true);

      loadCharacterButton(root).click();
      await pickFolder(root, completeFolderFiles("Second"));
      await vi.waitFor(
        () => expect(dialog(root).hasAttribute("open")).toBe(false),
        LOADING,
      );

      expect(await isOpen(first)).toBe(false);
      expect(await isOpen(first + 1)).toBe(true);
    });

    it("frees the sheet of a character that came after its dialog was closed, and keeps the one shown", async () => {
      const { root, sheet: first } = await shellOnRealCharacter();

      loadCharacterButton(root).click();
      reportFolder(dialogDropZone(root), completeFolderFiles("Late"));
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      await vi.waitFor(
        () => expect(dialog(root).textContent).toContain("Late"),
        LOADING,
      );

      expect(await isOpen(first + 1)).toBe(false);
      expect(await isOpen(first)).toBe(true);
    });

    it("frees the sheet shown when another shell takes the page", async () => {
      const { root, sheet: first } = await shellOnRealCharacter();

      renderWorkspaceShell(root, "0.1.0", character(), sheet, {
        bridgeOptions: testOptions,
      });

      expect(await isOpen(first)).toBe(false);
    });
  });

  it("does nothing if the toolbar button is clicked again while the dialog is already open, rather than restarting the widget", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    renderWorkspaceShell(root, "0.1.0", character("Ryu"), sheet, {
      bridgeOptions: testOptions,
    });

    loadCharacterButton(root).click();
    const firstWidget = dialog(root).querySelector(".file-input");
    loadCharacterButton(root).click();

    expect(dialog(root).querySelector(".file-input")).toBe(firstWidget);
  });

  it("a failed load in the popup shows the error there and leaves the original character and every section's state completely intact", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    renderWorkspaceShell(root, "0.1.0", character("Ryu"), sheet, {
      bridgeOptions: testOptions,
    });

    (await realTabButton(root, 2)).click(); // Sprites
    await vi.waitFor(() =>
      expect(
        root
          .querySelector("wuik-tabs")
          ?.shadowRoot?.querySelector('[aria-selected="true"]')?.textContent,
      ).toBe("Sprites"),
    );
    const groupToggle = root.querySelector<HTMLElement>(
      ".sprite-browser__group-toggle",
    );
    clickRow(groupToggle);
    expect(groupToggle?.hasAttribute("expanded")).toBe(true);

    loadCharacterButton(root).click();
    await pickFolder(root, folderMissingCns("Broken Character"));

    await vi.waitFor(() =>
      expect(
        dialog(root).querySelector(".file-input__status--error"),
      ).not.toBeNull(),
    );

    // The dialog stays open, showing the error...
    expect(dialog(root).hasAttribute("open")).toBe(true);
    // ...and the original character/workspace is completely unaffected.
    expect(root.querySelector('[slot="toolbar"]')?.textContent).toContain(
      "Ryu",
    );
    expect(
      root
        .querySelector(".sprite-browser__group-toggle")
        ?.hasAttribute("expanded"),
    ).toBe(true);
  });
});

/**
 * Narrow layout: below the kit app-shell's own 640px restack threshold the
 * vertical section list becomes a horizontal strip, so it stops eating
 * 136px of a 390px-wide screen.
 */
describe("renderWorkspaceShell on a narrow viewport", () => {
  type Listener = (event: { matches: boolean }) => void;
  let listeners: Listener[];
  let matches: boolean;

  beforeEach(() => {
    vi.useFakeTimers();
    listeners = [];
    matches = false;
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        media: query,
        get matches() {
          return matches;
        },
        addEventListener: (_type: string, listener: Listener) => {
          listeners.push(listener);
        },
        removeEventListener: (_type: string, listener: Listener) => {
          listeners = listeners.filter((entry) => entry !== listener);
        },
      })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("asks about the same 640px threshold the kit's app shell restacks at", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);

    expect(window.matchMedia).toHaveBeenCalledWith("(max-width: 640px)");
  });

  it("keeps the section list vertical on a wide viewport", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);

    expect(root.querySelector("wuik-tabs")?.getAttribute("orientation")).toBe(
      "vertical",
    );
  });

  it("starts with a horizontal section list when the viewport is already narrow", () => {
    matches = true;
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);

    expect(root.querySelector("wuik-tabs")?.getAttribute("orientation")).toBe(
      "horizontal",
    );
  });

  it("follows the viewport when it crosses the threshold in either direction", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);
    const tabs = root.querySelector("wuik-tabs");

    for (const listener of listeners) listener({ matches: true });
    expect(tabs?.getAttribute("orientation")).toBe("horizontal");

    for (const listener of listeners) listener({ matches: false });
    expect(tabs?.getAttribute("orientation")).toBe("vertical");
  });

  it("keeps the full Load character label on a wide viewport", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);
    const load = root.querySelector('[data-action="load-character"]');
    expect(load?.textContent).toBe("Load character…");
    expect(load?.hasAttribute("aria-label")).toBe(false);
  });

  it("shortens the Load character label to Load on a narrow viewport, keeping its full name for assistive technology, and follows the viewport", () => {
    matches = true;
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);
    const load = root.querySelector('[data-action="load-character"]');
    expect(load?.textContent).toBe("Load");
    expect(load?.getAttribute("aria-label")).toBe("Load character…");

    for (const listener of listeners) listener({ matches: false });
    expect(load?.textContent).toBe("Load character…");
    expect(load?.hasAttribute("aria-label")).toBe(false);
  });

  it("stops following the viewport once the shell is rendered again", () => {
    const root = document.createElement("div");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);
    const firstTabs = root.querySelector("wuik-tabs");
    renderWorkspaceShell(root, "0.1.0", character(), sheet);

    for (const listener of listeners) listener({ matches: true });

    expect(firstTabs?.getAttribute("orientation")).toBe("vertical");
    expect(root.querySelector("wuik-tabs")?.getAttribute("orientation")).toBe(
      "horizontal",
    );
  });
});

describe("renderWorkspaceShell: see the source of a state", () => {
  const publicWasmDir = path.resolve(
    import.meta.dirname,
    "..",
    "..",
    "public",
    "wasm",
  );
  const testOptions: WasmBridgeOptions = {
    fetchWasmExecSource: async () =>
      readFileSync(path.join(publicWasmDir, "wasm_exec.js"), "utf-8"),
    fetchWasmBytes: async () =>
      new Uint8Array(readFileSync(path.join(publicWasmDir, "character.wasm"))),
  };

  it("opens a popup with the lines of the state that plays the animation, read from its file", async () => {
    const hero = character();
    const first = hero.animations[0];
    if (first === undefined) throw new Error("no animation");
    first.number = 5;
    const state = hero.stateDefs[0];
    if (state === undefined) throw new Error("no state");
    state.number = 200;
    state.anim = 5;
    hero.constantsFile = "hero.cns";
    const text = "; a state\n[Statedef 200]\ntype = S\nanim = 5\n";
    const file = new File([text], "hero.cns");
    const root = document.createElement("div");
    document.body.append(root);
    try {
      renderWorkspaceShell(root, "0.1.0", hero, sheet, {
        bridgeOptions: testOptions,
        folderFiles: [{ file, relativePath: "hero/hero.cns" }],
      });
      await vi.waitFor(() =>
        expect(
          root
            .querySelector("wuik-tabs")
            ?.shadowRoot?.querySelectorAll('[role="tab"]').length,
        ).toBe(8),
      );
      root
        .querySelector("wuik-tabs")
        ?.shadowRoot?.querySelectorAll<HTMLElement>('[role="tab"]')[3]
        ?.click();
      await vi.waitFor(() =>
        expect(root.querySelector(".animation-player__source")).not.toBeNull(),
      );
      root.querySelector<HTMLElement>(".animation-player__source")?.click();
      await vi.waitFor(() => {
        expect(
          root.querySelector(".state-source .state-source__caption")
            ?.textContent,
        ).toBe("hero.cns, lines 1 to 4");
      });
      expect(
        root
          .querySelector(".state-source wuik-code-field")
          ?.getAttribute("value"),
      ).toBe(text.trimEnd());
    } finally {
      root.remove();
    }
  });
});

describe("the controllers of the states", () => {
  const publicWasmDir = path.resolve(
    import.meta.dirname,
    "..",
    "..",
    "public",
    "wasm",
  );
  const testOptions: WasmBridgeOptions = {
    fetchWasmExecSource: async () =>
      readFileSync(path.join(publicWasmDir, "wasm_exec.js"), "utf-8"),
    fetchWasmBytes: async () =>
      new Uint8Array(readFileSync(path.join(publicWasmDir, "character.wasm"))),
  };
  const testdataDir = path.resolve(
    import.meta.dirname,
    "..",
    "wasm",
    "testdata",
  );
  const fixture = (name: string): Uint8Array =>
    new Uint8Array(readFileSync(path.join(testdataDir, name)));

  beforeEach(() => {
    resetWasmBridgeForTests();
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  async function tab(root: HTMLElement, index: number): Promise<HTMLElement> {
    await vi.waitFor(() => {
      const found =
        root
          .querySelector("wuik-tabs")
          ?.shadowRoot?.querySelectorAll('[role="tab"]')[index] ?? null;
      if (found === null) throw new Error("tab not ready");
    });
    const found = root
      .querySelector("wuik-tabs")
      ?.shadowRoot?.querySelectorAll<HTMLElement>('[role="tab"]')[index];
    if (found === undefined) throw new Error("tab not ready");
    return found;
  }

  it("are asked for again when the section is opened again after the module could not be had", async () => {
    const loaded = await loadCharacter(
      new Uint8Array(new TextEncoder().encode("[Info]\nname = Ryu\n")),
      fixture("sample.air"),
      fixture("v1-basic.sff"),
      fixture("sample.cns"),
      null,
      null,
      testOptions,
    );
    if (!loaded.ok) throw new Error("expected a character");
    resetWasmBridgeForTests();
    let online = false;
    const root = document.createElement("div");
    document.body.appendChild(root);
    renderWorkspaceShell(root, "0.1.0", loaded.character, loaded.sheet, {
      bridgeOptions: {
        ...testOptions,
        fetchWasmBytes: async () => {
          if (!online || testOptions.fetchWasmBytes === undefined) {
            throw new Error("no network");
          }
          return testOptions.fetchWasmBytes();
        },
      },
    });

    (await tab(root, 5)).click();
    await vi.waitFor(() => {
      expect(root.querySelector(".workspace-shell__reading")?.textContent).toBe(
        "The states could not be read: no network",
      );
    });
    online = true;
    (await tab(root, 0)).click();
    (await tab(root, 5)).click();

    await vi.waitFor(() => {
      expect(root.querySelector(".command-list")).not.toBeNull();
    }, LOADING);
  });

  it("are read when a section that needs them is first opened, not before", async () => {
    const loaded = await loadCharacter(
      new Uint8Array(new TextEncoder().encode("[Info]\nname = Ryu\n")),
      fixture("sample.air"),
      fixture("v1-basic.sff"),
      fixture("sample.cns"),
      null,
      null,
      testOptions,
    );
    if (!loaded.ok) throw new Error("expected a character");
    const root = document.createElement("div");
    document.body.appendChild(root);
    renderWorkspaceShell(root, "0.1.0", loaded.character, loaded.sheet, {
      bridgeOptions: testOptions,
    });

    (await tab(root, 2)).click();
    await vi.waitFor(() => {
      expect(root.querySelector(".sprite-browser")).not.toBeNull();
    });
    expect(loaded.character.stateDefs[0]?.controllers).toEqual([]);

    (await tab(root, 5)).click();
    await vi.waitFor(() => {
      expect(root.querySelector(".command-list__legend")).not.toBeNull();
    });
    expect(loaded.character.stateDefs[0]?.controllers).toHaveLength(2);
  });
});
