// The persistent workspace shell (backlog item 020): toolbar + vertical
// sidebar section list + exactly one section visible at a time in main, with
// no page-level scroll and each section's own state preserved across
// switches. See .ux/screens/workspace-shell.md,
// .ux/decisions/001-workspace-navigation-model.md and
// .vibe/decisions/011-workspace-shell-tabs-composition-and-section-switch-detection.md
// for why the vertical `<wuik-tabs>` unit (tab-list + all four
// `<wuik-tab-panel>` sections) is composed as one piece inside
// `<wuik-app-shell>`'s main slot rather than split across its
// sidebar/main slots, and why a `MutationObserver` on each panel's `hidden`
// attribute (not `<wuik-tabs>`'s own click/keydown handling) drives
// auto-pause and focus-on-switch.
//
// Backlog item 021 (mid-session character switching): the toolbar's "Load
// character…" button opens a `<wuik-dialog>` (`web-ui-kit` item 016)
// hosting the same folder-based `character-file-input-view.ts` widget the
// launch screen uses, rendered fresh every time the dialog opens so a
// cancelled/failed previous attempt never leaks into the next one. Only a
// *successful* load (`onLoaded`) replaces anything — closing the dialog any
// other way (Esc, backdrop, close button) leaves the currently loaded
// character and every section's state completely untouched, since nothing
// outside the dialog is touched until then. A successful load never
// recreates `<wuik-tabs>` itself (which has no public API to reselect a
// specific tab, see decision 011) — it re-invokes each section's own render
// function on its *existing* container, which is what naturally resets that
// section's own state to default while the sidebar's current selection,
// being untouched, stays exactly where it was.
import type { TabChangeDetail } from "@openkakutou/web-ui-kit";
import { renderChecksSection } from "../checks/checks-section.ts";
import { renderAnimationTriggers } from "../game-mode/animation-triggers.ts";
import type { AnimationTriggersHandle } from "../game-mode/animation-triggers.ts";
import { renderCommandList } from "../game-mode/command-list.ts";
import type { CommandListHandle } from "../game-mode/command-list.ts";
import { onLocaleChange, t } from "../i18n/i18n.ts";
import { renderCharacterFileInput } from "../input/character-file-input-view.ts";
import type { CharacterFileInputOptions } from "../input/character-file-input.ts";
import type { GatheredFile } from "../input/folder-entries.ts";
import { renderBeginnerModeToggle } from "../preferences/beginner-mode-toggle.ts";
import { renderSoundBrowser } from "../sounds/sound-browser.ts";
import type { SoundBrowserHandle } from "../sounds/sound-browser.ts";
import type { SoundEffects } from "../sounds/sound-cues.ts";
import type { SoundDecoderOptions } from "../sounds/sound-decoder.ts";
import { renderAnimationPlayer } from "../viewer/animation-player.ts";
import type { AnimationPlayerHandle } from "../viewer/animation-player.ts";
import { renderCharacteristicsPanel } from "../viewer/characteristics-panel.ts";
import { renderPalettePicker } from "../viewer/palette-picker.ts";
import { renderSpriteBrowser } from "../viewer/sprite-browser.ts";
import type { SpriteBrowserHandle } from "../viewer/sprite-browser.ts";
import { createStateSourceReader } from "../viewer/state-source.ts";
import type { StateMark } from "../viewer/state-source.ts";
import {
  type ControllersResult,
  type SpriteSheet,
  closeSheet,
  controllersPending,
  loadControllers,
} from "../wasm/bridge.ts";
import type { CharacterData } from "../wasm/types.ts";
import { createLocaleSwitcher, createThemeSwitch } from "./chrome-controls.ts";
import { type NavTarget, SECTION_IDS, type SectionId } from "./navigation.ts";
import { createSectionRouter } from "./section-router.ts";
import { createStateSourceDialog } from "./state-source-dialog.ts";
import type { SourceRequest } from "./state-source-dialog.ts";

// The app's own brand name -- a proper noun, deliberately never translated
// (see .vibe/decisions/019-i18n-integration-approach.md).
const APP_TITLE = "Character Viewer";

/** The sections that read the controllers of the states: the others (characteristics, palette, sprites) never do. */
const NEEDS_STATES: ReadonlySet<SectionId> = new Set([
  "animation",
  "inGamePreview",
  "commands",
  "checks",
]);

/** Resolves after the browser has drawn what was asked of it, so that a long task right after does not hold a line back. */
function afterPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== "function") {
      setTimeout(resolve, 0);
      return;
    }
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });
}

// The kit's own `<wuik-app-shell>` restacks at this width; the section list
// turns into a horizontal strip at the same point (it is a media query for
// `matchMedia`, so it cannot be a design token).
const NARROW_VIEWPORT_QUERY = "(max-width: 640px)";

/** One entry per section, in mount order — pairs each `<wuik-tab-panel>`
 * with the translation key/default driving both its `label` attribute and
 * its rendered tab button's text (see the ADR above for why both need
 * updating on a locale change). */
interface SectionLabel {
  key: string;
  defaultValue: string;
}

const SECTION_LABELS: readonly SectionLabel[] = [
  { key: "shell.section.characteristics", defaultValue: "Characteristics" },
  { key: "shell.section.palette", defaultValue: "Palette" },
  { key: "shell.section.sprites", defaultValue: "Sprites" },
  { key: "shell.section.animation", defaultValue: "Animation" },
  { key: "shell.section.inGamePreview", defaultValue: "In-game preview" },
  { key: "shell.section.commands", defaultValue: "Commands" },
  { key: "shell.section.sounds", defaultValue: "Sounds" },
  { key: "shell.section.checks", defaultValue: "Checks" },
];

/**
 * Retranslates every section tab: a `<wuik-tab-panel>`'s `label` is the tab's
 * text and the panel's name, and the kit keeps the tab, its selection and its
 * focus when it changes (kit 0.29).
 */
function retranslateSectionTabs(panels: readonly HTMLElement[]): void {
  panels.forEach((panel, index) => {
    panel.setAttribute(
      "label",
      t(SECTION_LABELS[index].key, SECTION_LABELS[index].defaultValue),
    );
  });
}

export interface WorkspaceShellOptions {
  /** Forwarded to every section's own WASM bridge calls; injectable for testing. */
  bridgeOptions?: CharacterFileInputOptions;
  /** Every file of the folder the character was loaded from; the palette page looks the palette files the character names up in it. */
  folderFiles?: GatheredFile[];
  /** Forwarded to the Sounds section's decoder (snd's WASM build); injectable for testing. */
  soundDecoderOptions?: SoundDecoderOptions;
}

interface Section {
  /** The `<wuik-tab-panel>` itself — what `<wuik-tabs>` toggles `hidden` on. */
  panel: HTMLElement;
  /** The plain container inside `panel` that the section's own render function owns. */
  container: HTMLElement;
}

function createSection(tabs: HTMLElement, label: string): Section {
  const panel = document.createElement("wuik-tab-panel");
  panel.setAttribute("label", label);
  panel.className = "workspace-shell__section";

  const container = document.createElement("div");
  container.className = "workspace-shell__section-content";
  panel.appendChild(container);

  tabs.appendChild(panel);
  return { panel, container };
}

/**
 * Moves focus to a newly visible section's own heading, per every section
 * spec's own "Focus after each action" requirement. Every section opens
 * with a `<wuik-section-header>`, whose heading is programmatically
 * focusable through its own `focusHeading()`.
 */
function focusSectionHeading(panel: HTMLElement): void {
  const header = panel.querySelector<
    HTMLElement & { focusHeading?: () => void }
  >("wuik-section-header");
  header?.focusHeading?.();
}

/**
 * Keeps `tabs` vertical on a wide viewport and horizontal on a narrow one,
 * following the viewport live. Returns the function that stops following.
 * `window.matchMedia` is absent in some test environments: the list then
 * simply stays vertical.
 */
function followNarrowViewport(apply: (narrow: boolean) => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(NARROW_VIEWPORT_QUERY);
  const onChange = (event: { matches: boolean }): void => apply(event.matches);
  apply(query.matches);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/**
 * `renderWorkspaceShell` is only ever really invoked once per session (once
 * the launch screen hands off), but tests call it repeatedly — torn down at
 * the top of every call, before a fresh one is made, so a locale-change
 * subscription from a previous call never accumulates or fires against
 * content no longer on the page. Mirrors `character-editor`'s own
 * equivalent (`.vibe/decisions/019-i18n-integration-approach.md`).
 */
let currentUnsubscribeLocaleChange: (() => void) | undefined;
/** Same "torn down at the top of every call" shape, for the narrow-viewport listener. */
let currentStopFollowingViewport: (() => void) | undefined;
/** Same shape, for the theme switch's own listeners. */
let currentDestroyChromeControls: (() => void) | undefined;
/** Same shape, for the history listener of the links between sections. */
let currentStopRouter: (() => void) | undefined;
/** Same shape, for the sheet of the character shown: the module keeps it until it is closed. */
let currentCloseSheet: (() => void) | undefined;

/**
 * Renders the workspace shell into `root`, replacing its previous content.
 * `character`/`sheet` must already be a successfully loaded character —
 * the shell only ever exists once the launch screen has produced one. The
 * shell takes the sheet: it closes it when it shows another character.
 */
export function renderWorkspaceShell(
  root: HTMLElement,
  version: string,
  character: CharacterData,
  sheet: SpriteSheet,
  options: WorkspaceShellOptions = {},
): void {
  currentUnsubscribeLocaleChange?.();
  currentUnsubscribeLocaleChange = undefined;
  currentStopFollowingViewport?.();
  currentStopFollowingViewport = undefined;
  currentDestroyChromeControls?.();
  currentDestroyChromeControls = undefined;
  currentStopRouter?.();
  currentStopRouter = undefined;
  currentCloseSheet?.();
  currentCloseSheet = undefined;
  root.replaceChildren();

  const shell = document.createElement("wuik-app-shell");

  const toolbar = document.createElement("wuik-toolbar");
  toolbar.slot = "toolbar";
  toolbar.setAttribute("role", "banner");
  const toolbarRow = document.createElement("div");
  toolbarRow.className = "workspace-shell__toolbar";

  const title = document.createElement("span");
  title.className = "app-title";
  title.textContent = APP_TITLE;
  const versionLabel = document.createElement("span");
  versionLabel.className = "app-version";
  versionLabel.textContent = `v${version}`;
  const brand = document.createElement("div");
  brand.className = "workspace-shell__brand";
  brand.append(title, versionLabel);

  const characterName = document.createElement("span");
  characterName.className = "workspace-shell__character-name";
  characterName.textContent = character.name;
  characterName.title = character.name;

  const actions = document.createElement("div");
  actions.className = "workspace-shell__actions";

  // "Load character…" (backlog item 021): opens a dialog hosting the same
  // folder-input widget the launch screen uses, over the still-visible,
  // still-usable workspace — see the module-level doc comment above.
  const loadCharacterButton = document.createElement("wuik-button");
  loadCharacterButton.className = "workspace-shell__load-character-button";
  loadCharacterButton.setAttribute("variant", "secondary");
  loadCharacterButton.dataset.action = "load-character";
  // On a viewport as narrow as a phone the toolbar has no room for the long
  // label: a short visible one, the full name kept for assistive technology.
  let narrowViewport = false;
  function paintLoadLabel(): void {
    const full = t("shell.loadCharacter", "Load character…");
    if (narrowViewport) {
      loadCharacterButton.textContent = t("shell.loadCharacterShort", "Load");
      loadCharacterButton.setAttribute("aria-label", full);
    } else {
      loadCharacterButton.textContent = full;
      loadCharacterButton.removeAttribute("aria-label");
    }
  }
  paintLoadLabel();

  const loadCharacterDialog = document.createElement("wuik-dialog");
  loadCharacterDialog.className = "workspace-shell__load-character-dialog";

  const loadCharacterHeading = document.createElement("span");
  loadCharacterHeading.slot = "heading";
  loadCharacterHeading.textContent = t(
    "shell.loadCharacterDialog.heading",
    "Load a different character",
  );
  loadCharacterDialog.appendChild(loadCharacterHeading);

  const loadCharacterInputContainer = document.createElement("div");
  loadCharacterDialog.appendChild(loadCharacterInputContainer);

  // Preferences popup (backlog item 022): a toolbar icon opens a
  // `<wuik-dialog>` hosting the "Beginner mode" toggle. Unlike the "Load
  // character…" dialog, this one's content has no transient per-open state
  // to discard, so it's rendered once here rather than fresh on every open.
  const preferencesButton = document.createElement("wuik-button");
  preferencesButton.className = "workspace-shell__preferences-button";
  preferencesButton.setAttribute("variant", "ghost");
  preferencesButton.dataset.action = "preferences";
  const preferencesIcon = document.createElementNS(
    "http://www.w3.org/2000/svg",
    "svg",
  );
  preferencesIcon.setAttribute("viewBox", "0 0 16 16");
  preferencesIcon.setAttribute("aria-hidden", "true");
  // Three sliders, not a sun: a sun beside the theme switch reads as the theme.
  preferencesIcon.innerHTML =
    '<path d="M2 4h12M2 8h12M2 12h12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"></path>' +
    '<circle cx="5" cy="4" r="1.75" fill="currentColor"></circle>' +
    '<circle cx="11" cy="8" r="1.75" fill="currentColor"></circle>' +
    '<circle cx="7" cy="12" r="1.75" fill="currentColor"></circle>';
  // The kit's button of one glyph: no side padding, named by `aria-label`.
  preferencesButton.setAttribute("icon", "");
  preferencesButton.setAttribute(
    "aria-label",
    t("shell.preferences", "Preferences"),
  );
  preferencesButton.append(preferencesIcon);

  const preferencesTooltip = document.createElement("wuik-tooltip");
  preferencesTooltip.setAttribute(
    "text",
    t("shell.preferences", "Preferences"),
  );
  preferencesTooltip.setAttribute("placement", "bottom");
  preferencesTooltip.appendChild(preferencesButton);

  const preferencesDialog = document.createElement("wuik-dialog");
  preferencesDialog.className = "workspace-shell__preferences-dialog";

  const preferencesHeading = document.createElement("span");
  preferencesHeading.slot = "heading";
  preferencesHeading.textContent = t(
    "shell.preferencesDialog.heading",
    "Preferences",
  );
  preferencesDialog.appendChild(preferencesHeading);

  const preferencesToggleContainer = document.createElement("div");
  preferencesDialog.appendChild(preferencesToggleContainer);
  renderBeginnerModeToggle(preferencesToggleContainer);

  preferencesButton.addEventListener("click", () => {
    preferencesDialog.toggleAttribute("open", true);
  });

  const localeSwitcher = createLocaleSwitcher();
  const themeSwitch = createThemeSwitch();
  currentDestroyChromeControls = () => {
    localeSwitcher.destroy();
    themeSwitch.destroy();
  };
  actions.append(
    loadCharacterButton,
    loadCharacterDialog,
    preferencesTooltip,
    preferencesDialog,
    themeSwitch.element,
    localeSwitcher.element,
  );
  toolbarRow.append(brand, characterName, actions);
  toolbar.appendChild(toolbarRow);
  shell.appendChild(toolbar);

  // "See the source" of a state: one popup for the sections, reading the
  // files of the character shown (replaced when another is loaded).
  let stateSourceReader = createStateSourceReader({
    character,
    files: options.folderFiles ?? [],
    bridgeOptions: options.bridgeOptions,
    readStates: () => readStatesOf(character),
  });
  const stateSourceDialog = createStateSourceDialog(() => stateSourceReader);
  shell.appendChild(stateSourceDialog.element);
  const showSource = (requests: SourceRequest[]): void => {
    void stateSourceDialog.show(requests);
  };
  const showStateSource = (states: number[], mark?: StateMark): void => {
    showSource(states.map((state) => ({ state, mark })));
  };
  const showAnimationSource = (animation: number, frame: number): void => {
    showSource([{ animation, frame }]);
  };

  /**
   * The controllers of the states are read when a section that needs them is
   * first wanted (the library's load leaves them out: decision 036). The
   * Sounds list, built at once, is told when they are there.
   */
  async function readStatesOf(
    character: CharacterData,
  ): Promise<ControllersResult> {
    const result = await loadControllers(character, options.bridgeOptions);
    if (result.ok && character === currentCharacter) {
      handles.soundBrowser?.statesRead();
    }
    return result;
  }

  const tabs = document.createElement("wuik-tabs");
  tabs.setAttribute("orientation", "vertical");
  tabs.className = "workspace-shell__nav";
  const stopFollowingTabs = followNarrowViewport((narrow) => {
    tabs.setAttribute("orientation", narrow ? "horizontal" : "vertical");
  });
  const stopFollowingLoadLabel = followNarrowViewport((narrow) => {
    narrowViewport = narrow;
    paintLoadLabel();
  });
  currentStopFollowingViewport = () => {
    stopFollowingTabs();
    stopFollowingLoadLabel();
  };

  // Order matters: `<wuik-tabs>` selects index 0 by default with no
  // programmatic API to change it (see the ADR above), so Characteristics
  // must be created first to land there on first mount, matching the
  // launch screen -> workspace transition's own requirement.
  const characteristics = createSection(
    tabs,
    t(SECTION_LABELS[0].key, SECTION_LABELS[0].defaultValue),
  );
  const palette = createSection(
    tabs,
    t(SECTION_LABELS[1].key, SECTION_LABELS[1].defaultValue),
  );
  const sprites = createSection(
    tabs,
    t(SECTION_LABELS[2].key, SECTION_LABELS[2].defaultValue),
  );
  const animation = createSection(
    tabs,
    t(SECTION_LABELS[3].key, SECTION_LABELS[3].defaultValue),
  );
  const inGamePreview = createSection(
    tabs,
    t(SECTION_LABELS[4].key, SECTION_LABELS[4].defaultValue),
  );
  const commands = createSection(
    tabs,
    t(SECTION_LABELS[5].key, SECTION_LABELS[5].defaultValue),
  );
  const sounds = createSection(
    tabs,
    t(SECTION_LABELS[6].key, SECTION_LABELS[6].defaultValue),
  );
  const checks = createSection(
    tabs,
    t(SECTION_LABELS[7].key, SECTION_LABELS[7].defaultValue),
  );

  shell.appendChild(tabs);
  root.appendChild(shell);

  /**
   * The handles of the sections built so far — kept as one mutable record
   * (backlog item 021) so a later "Load character…" success can `pause()`
   * whichever previous handles exist before discarding them, and so the
   * `MutationObserver` below always reacts against whichever handles are
   * current rather than the ones captured at initial mount. A section other
   * than Characteristics and Sounds is built when it is first opened, so its
   * handle is absent until then.
   */
  interface SectionHandles {
    spriteBrowser?: SpriteBrowserHandle;
    animationPlayer?: AnimationPlayerHandle;
    animationTriggers?: AnimationTriggersHandle;
    commandList?: CommandListHandle;
    soundBrowser?: SoundBrowserHandle;
  }
  const handles: SectionHandles = {};
  // Tracks whichever character is currently loaded — updated by
  // `loadCharacterIntoSections` (backlog item 021) — so a later locale
  // change re-renders Characteristics from the *current* character, not the
  // one this function was first called with.
  let currentCharacter = character;

  // The links between sections (item 034): a name in one section opens what
  // it names in another, through the history, so that Back returns.
  const containers: Record<SectionId, HTMLElement> = {
    characteristics: characteristics.container,
    palette: palette.container,
    sprites: sprites.container,
    animation: animation.container,
    inGamePreview: inGamePreview.container,
    commands: commands.container,
    sounds: sounds.container,
    checks: checks.container,
  };

  /**
   * What a link can open is known from the data, not from the section: the
   * sections are built when first opened, and a link is drawn (and asked
   * "can it open?") in a section that may be built before the one it names.
   */
  function hasTarget(target: NavTarget): boolean {
    switch (target.section) {
      case "animation":
        return currentCharacter.animations.some(
          (animation) => animation.number === target.number,
        );
      case "sounds":
        return (
          handles.soundBrowser?.hasSound(target.group, target.sample) ?? false
        );
      case "commands":
        return currentCharacter.stateDefs.some(
          (stateDef) => stateDef.number === target.state,
        );
      case "sprites":
        return currentCharacter.sprites.some((group) =>
          group.sprites.some(
            (sprite) =>
              sprite.group === target.group && sprite.image === target.image,
          ),
        );
    }
  }

  function showTarget(target: NavTarget): void {
    buildSection(target.section, () => {
      switch (target.section) {
        case "animation":
          handles.animationPlayer?.showAnimation(target.number);
          return;
        case "sounds":
          handles.soundBrowser?.showSound(target.group, target.sample);
          return;
        case "commands":
          handles.commandList?.showState(target.state);
          return;
        case "sprites":
          handles.spriteBrowser?.showSprite(target.group, target.image);
          return;
      }
    });
  }

  const router = createSectionRouter({
    selectSection: (id) => tabs.select(SECTION_IDS.indexOf(id)),
    currentSection: () => SECTION_IDS[tabs.selectedIndex] ?? "characteristics",
    section: (id) => ({
      root: containers[id],
      has: hasTarget,
      show: showTarget,
    }),
  });
  currentStopRouter = router.stop;
  const navigation = router.navigation;

  // The sounds of the character, for the sections that play them with an animation.
  const soundEffects: SoundEffects = {
    play: (group, sample) => handles.soundBrowser?.playEffect(group, sample),
    hasSounds: () => handles.soundBrowser?.hasSounds() ?? false,
  };

  /** The folder and the file the sections of the character shown read from. */
  let currentSheet = sheet;
  let currentFolderFiles: GatheredFile[] = options.folderFiles ?? [];
  /** What the palette page chose, for a section built after the choice. */
  let paletteChosen: { override: Uint8Array | null; slot: number | null } = {
    override: null,
    slot: null,
  };
  const built = new Set<SectionId>();

  /** Gives a section just built what the palette page already chose. */
  function applyPalette(handle: {
    setPaletteOverride(bytes: Uint8Array | null): void;
    setPaletteSlot?(slot: number): void;
  }): void {
    if (paletteChosen.override !== null) {
      handle.setPaletteOverride(paletteChosen.override);
    }
    if (paletteChosen.slot !== null)
      handle.setPaletteSlot?.(paletteChosen.slot);
  }

  /**
   * Builds a section's content the first time it is wanted: opened, or named
   * by a link. Building eight sections at once made the first screen wait for
   * seven that nobody was looking at (measured, decision 034).
   */
  function buildSection(id: SectionId, whenBuilt?: () => void): void {
    if (built.has(id)) {
      whenBuilt?.();
      return;
    }
    built.add(id);
    const character = currentCharacter;
    if (!NEEDS_STATES.has(id) || !controllersPending(character)) {
      buildSectionNow(id);
      whenBuilt?.();
      return;
    }
    // The states are read first, in one task that cannot be cut: the line
    // that says so is drawn before it starts.
    const container = containers[id];
    const waiting = document.createElement("p");
    waiting.className = "workspace-shell__reading";
    waiting.setAttribute("role", "status");
    waiting.textContent = t("shell.readingStates", "Reading the states…");
    container.replaceChildren(waiting);
    void afterPaint()
      .then(() => readStatesOf(character))
      .then((result) => {
        if (character !== currentCharacter) return;
        if (!result.ok) {
          waiting.textContent = t(
            "shell.readingStatesError",
            "The states could not be read: {{error}}",
            { error: result.error },
          );
          // Nothing was read: opening the section again asks again.
          if (controllersPending(character)) built.delete(id);
          return;
        }
        container.replaceChildren();
        buildSectionNow(id);
        whenBuilt?.();
      });
  }

  function buildSectionNow(id: SectionId): void {
    const character = currentCharacter;
    const sheet = currentSheet;
    switch (id) {
      case "characteristics":
        renderCharacteristicsPanel(characteristics.container, character, {
          navigation,
        });
        return;
      case "sprites": {
        const handle = renderSpriteBrowser(sprites.container, character, sheet);
        handles.spriteBrowser = handle;
        applyPalette(handle);
        return;
      }
      case "animation": {
        const handle = renderAnimationPlayer(
          animation.container,
          character,
          sheet,
          {
            navigation,
            soundEffects,
            showStateSource,
            showAnimationSource,
          },
        );
        handles.animationPlayer = handle;
        applyPalette(handle);
        return;
      }
      case "inGamePreview": {
        const handle = renderAnimationTriggers(
          inGamePreview.container,
          character,
          sheet,
        );
        handles.animationTriggers = handle;
        applyPalette(handle);
        return;
      }
      case "commands": {
        const handle = renderCommandList(commands.container, character, sheet, {
          navigation,
          soundEffects,
          showStateSource,
        });
        handles.commandList = handle;
        applyPalette(handle);
        return;
      }
      case "sounds":
        handles.soundBrowser = renderSoundBrowser(
          sounds.container,
          character,
          currentFolderFiles,
          {
            soundDecoderOptions: options.soundDecoderOptions,
            statesRead: !controllersPending(character),
            navigation,
            onListed: () => router.changed(),
          },
        );
        return;
      case "checks":
        renderChecksSection(checks.container, character, {
          navigation,
          showSource,
          soundListing: () =>
            handles.soundBrowser?.listing() ??
            Promise.resolve({ status: "unavailable" }),
        });
        return;
      case "palette":
        renderPalettePicker(palette.container, character, sheet, {
          folderFiles: currentFolderFiles,
          onPaletteChange: (overridePaletteBytes) => {
            paletteChosen = {
              ...paletteChosen,
              override: overridePaletteBytes,
            };
            handles.spriteBrowser?.setPaletteOverride(overridePaletteBytes);
            handles.animationPlayer?.setPaletteOverride(overridePaletteBytes);
            handles.animationTriggers?.setPaletteOverride(overridePaletteBytes);
            handles.commandList?.setPaletteOverride(overridePaletteBytes);
          },
          onPaletteSlotChange: (slot) => {
            paletteChosen = { ...paletteChosen, slot };
            handles.animationPlayer?.setPaletteSlot(slot);
            handles.animationTriggers?.setPaletteSlot(slot);
            handles.commandList?.setPaletteSlot(slot);
          },
        });
        return;
    }
  }

  /**
   * Replaces the character the sections show, pausing whichever previous
   * handles exist first (backlog item 021 — a character switch must not
   * leave a self-rescheduling playback timer running against a container
   * about to be replaced). The sections already built are emptied and the
   * one on view is built again; the others are built when opened. Never
   * touches `tabs`/the panels themselves, so the sidebar's currently active
   * section stays selected — `<wuik-tabs>` has no public API to reselect a
   * specific tab (decision 011), so simply never re-creating it is what
   * satisfies that requirement.
   */
  function loadCharacterIntoSections(
    nextCharacter: CharacterData,
    nextSheet: SpriteSheet,
    nextFolderFiles: GatheredFile[],
  ): void {
    stateSourceReader = createStateSourceReader({
      character: nextCharacter,
      files: nextFolderFiles,
      bridgeOptions: options.bridgeOptions,
      readStates: () => readStatesOf(nextCharacter),
    });
    handles.animationPlayer?.pause();
    handles.animationTriggers?.pause();
    handles.commandList?.pause();
    handles.soundBrowser?.pause();

    currentCharacter = nextCharacter;
    currentCloseSheet?.();
    currentCloseSheet = () => closeSheet(nextSheet);
    currentSheet = nextSheet;
    currentFolderFiles = nextFolderFiles;
    paletteChosen = { override: null, slot: null };
    characterName.textContent = nextCharacter.name;

    for (const key of Object.keys(handles) as (keyof SectionHandles)[]) {
      delete handles[key];
    }
    built.clear();
    for (const container of Object.values(containers)) {
      container.replaceChildren();
    }
    buildSection("characteristics");
    // Sounds are listed from the .snd as soon as the character is: a link to
    // a sound, in any section, asks whether it exists.
    buildSection("sounds");
    const onView = SECTION_IDS[tabs.selectedIndex] ?? "characteristics";
    buildSection(onView);
    // The palette page applies the palette the .def names to the sections that
    // draw sprites, so it is built too. A section built before it is done is
    // given its choice when it makes one.
    buildSection("palette");
    // The sections drew their names before the handles that tell what can be opened existed.
    router.changed();
  }

  loadCharacterIntoSections(character, sheet, options.folderFiles ?? []);

  // "Load character…" (backlog item 021): the folder-input widget is
  // rendered fresh every time the dialog opens, so a cancelled or failed
  // previous attempt never leaks into the next one — closing the dialog any
  // other way than a successful load simply discards this container's
  // current content, touching nothing else. Only `onLoaded` (a real success)
  // closes the dialog and switches the workspace.
  //
  // Two guards, both found via UI/UX expert consultation:
  // - A no-op if the dialog is already open, so a repeat click can't render
  //   a second fresh widget instance on top of one already validating.
  // - `onLoaded`'s own check that the dialog is *still* open at the moment
  //   it fires: the folder-read/WASM call it resolves from is async, so a
  //   user who already dismissed the dialog (Esc/backdrop/close button)
  //   before it resolved must not have their workspace silently swapped out
  //   from under them by a late success they no longer asked for.
  loadCharacterButton.addEventListener("click", () => {
    if (loadCharacterDialog.hasAttribute("open")) return;
    renderCharacterFileInput(loadCharacterInputContainer, {
      onLoaded: (nextCharacter, nextSheet, nextFolderFiles) => {
        if (!loadCharacterDialog.hasAttribute("open")) {
          closeSheet(nextSheet);
          return;
        }
        loadCharacterDialog.toggleAttribute("open", false);
        loadCharacterIntoSections(nextCharacter, nextSheet, nextFolderFiles);
      },
      bridgeOptions: options.bridgeOptions,
    });
    loadCharacterDialog.toggleAttribute("open", true);
  });

  // A single observer reacts to whichever panel `<wuik-tabs>` just
  // hid/revealed, regardless of whether the switch came from a click or a
  // keyboard arrow — `hidden` is the only signal the component exposes.
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      const panel = mutation.target as HTMLElement;
      if (panel.hidden) {
        if (panel === animation.panel) {
          handles.animationPlayer?.pause();
        }
        if (panel === inGamePreview.panel) {
          handles.animationTriggers?.pause();
        }
        if (panel === commands.panel) {
          handles.commandList?.pause();
        }
        if (panel === sounds.panel) {
          handles.soundBrowser?.pause();
        }
      }
    }
  });
  for (const section of [
    characteristics,
    palette,
    sprites,
    animation,
    inGamePreview,
    commands,
    sounds,
  ]) {
    observer.observe(section.panel, {
      attributes: true,
      attributeFilter: ["hidden"],
    });
  }

  // Focus: an arrow key (or Home/End) moves between sections without
  // leaving the section list, so it can be pressed again; activating an
  // entry (a click, or Enter/Space) moves focus to the section's heading,
  // even for the entry already selected. `<wuik-tabs>` says which of the two
  // happened in `wuik-tab-change`'s `trigger` (kit 0.24).
  tabs.addEventListener("wuik-tab-change", (event) => {
    const detail = (event as CustomEvent<TabChangeDetail>).detail;
    const opened = SECTION_IDS[detail.index];
    if (opened !== undefined) buildSection(opened);
    if (opened === "sounds") {
      handles.soundBrowser?.prepare();
      const character = currentCharacter;
      if (controllersPending(character)) {
        void afterPaint().then(() => readStatesOf(character));
      }
    }
    if (detail.trigger === "activation") focusSectionHeading(detail.panel);
    // A section chosen by hand is the address; one opened by a link has its own entry.
    const id = SECTION_IDS[detail.index];
    if (detail.trigger !== "api" && id !== undefined) router.sectionChanged(id);
  });

  // Characteristics starts selected (never transitions through a `hidden`
  // mutation itself, so the observer above never fires for it on mount) —
  // its own initial focus move is done explicitly here instead.
  focusSectionHeading(characteristics.panel);
  // What the address names, once `<wuik-tabs>` has built its tabs.
  setTimeout(() => router.start(), 0);

  const allPanels = [
    characteristics,
    palette,
    sprites,
    animation,
    inGamePreview,
    commands,
    sounds,
    checks,
  ].map((section) => section.panel);

  // Live locale switching (backlog item 018): the characteristics panel
  // carries no state of its own, so it's simply re-rendered from the
  // character data already held in this closure; every other section owns
  // live/async state and retranslates its own already-shown text in place
  // via its own internal subscription (see
  // .vibe/decisions/019-i18n-integration-approach.md).
  currentUnsubscribeLocaleChange = onLocaleChange(() => {
    retranslateSectionTabs(allPanels);
    renderCharacteristicsPanel(characteristics.container, currentCharacter, {
      navigation,
    });
    paintLoadLabel();
    loadCharacterHeading.textContent = t(
      "shell.loadCharacterDialog.heading",
      "Load a different character",
    );
    preferencesButton.setAttribute(
      "aria-label",
      t("shell.preferences", "Preferences"),
    );
    preferencesTooltip.setAttribute(
      "text",
      t("shell.preferences", "Preferences"),
    );
    preferencesHeading.textContent = t(
      "shell.preferencesDialog.heading",
      "Preferences",
    );
  });
}
