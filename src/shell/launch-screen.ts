// The launch screen (backlog item 020): the app's one genuinely sequential
// "step" — loading the very first character of the session. Full-frame, no
// toolbar/sidebar chrome (there's nothing to navigate to yet), reusing the
// existing 4-file input widget exactly as it already behaves. See
// .ux/screens/launch-screen.md and
// .ux/decisions/001-workspace-navigation-model.md.
import { onLocaleChange, t } from "../i18n/i18n.ts";
import {
  type CharacterFileInputViewOptions,
  renderCharacterFileInput,
} from "../input/character-file-input-view.ts";
import type { CharacterFileInputOptions } from "../input/character-file-input.ts";
import { createLocaleSwitcher, createThemeSwitch } from "./chrome-controls.ts";

// The app's own brand name -- a proper noun, deliberately never translated
// (see .vibe/decisions/019-i18n-integration-approach.md).
const APP_TITLE = "Character Viewer";

/** One line per section: its translated name (same key as the section list) and what it shows. */
const FEATURES: readonly {
  id: string;
  sectionKey: string;
  sectionDefault: string;
  textDefault: string;
}[] = [
  {
    id: "characteristics",
    sectionKey: "shell.section.characteristics",
    sectionDefault: "Characteristics",
    textDefault:
      "name, author, animation and sprite counts, states and referenced files.",
  },
  {
    id: "palette",
    sectionKey: "shell.section.palette",
    sectionDefault: "Palette",
    textDefault: "preview an external .act palette on every sprite and frame.",
  },
  {
    id: "sprites",
    sectionKey: "shell.section.sprites",
    sectionDefault: "Sprites",
    textDefault:
      "browse the whole .sff sheet, group by group, with zoom and pan.",
  },
  {
    id: "animation",
    sectionKey: "shell.section.animation",
    sectionDefault: "Animation",
    textDefault:
      "play any animation frame by frame, show its collision boxes, export a GIF.",
  },
  {
    id: "inGamePreview",
    sectionKey: "shell.section.inGamePreview",
    sectionDefault: "In-game preview",
    textDefault: "trigger animations as in a match.",
  },
  {
    id: "commands",
    sectionKey: "shell.section.commands",
    sectionDefault: "Commands",
    textDefault:
      "see each command's input, time and buffer, the state it leads to, and play its animation.",
  },
  {
    id: "sounds",
    sectionKey: "shell.section.sounds",
    sectionDefault: "Sounds",
    textDefault:
      "hear each sound of the .snd by group and number, with the states that play it.",
  },
  {
    id: "checks",
    sectionKey: "shell.section.checks",
    sectionDefault: "Checks",
    textDefault:
      "what the character lacks: animations, portraits, states and sprites its files name and do not define.",
  },
];

/** Same "torn down at the top of every call" shape as every other screen's locale subscription. */
let currentUnsubscribeLocaleChange: (() => void) | undefined;
/** Same shape, for the language and theme controls of the screen's corner. */
let currentDestroyChromeControls: (() => void) | undefined;

export interface LaunchScreenOptions {
  /** Called once the 4 required files have validated and the character has loaded. */
  onLoaded: CharacterFileInputViewOptions["onLoaded"];
  /** Forwarded to the file input's WASM bridge; injectable for testing. */
  bridgeOptions?: CharacterFileInputOptions;
}

/**
 * Renders the launch screen into `root`, replacing its previous content.
 * `root` itself is expected to fill the viewport (the height chain is
 * established once, in `style.css`) — this function only supplies the
 * centered frame and the reused file input widget inside it.
 */
export function renderLaunchScreen(
  root: HTMLElement,
  options: LaunchScreenOptions,
): void {
  currentUnsubscribeLocaleChange?.();
  currentUnsubscribeLocaleChange = undefined;
  currentDestroyChromeControls?.();
  currentDestroyChromeControls = undefined;
  root.replaceChildren();

  const frame = document.createElement("div");
  frame.className = "launch-screen";

  // The language and the theme are chosen before a character is open.
  const chrome = document.createElement("div");
  chrome.className = "launch-screen__chrome";
  const themeSwitch = createThemeSwitch();
  const localeSwitcher = createLocaleSwitcher();
  chrome.append(themeSwitch.element, localeSwitcher.element);
  currentDestroyChromeControls = () => {
    themeSwitch.destroy();
    localeSwitcher.destroy();
  };

  const card = document.createElement("div");
  card.className = "launch-screen__card";

  // Names the app and says what it does: the one place a first-time user
  // learns where they are before choosing a folder.
  const header = document.createElement("header");
  header.className = "launch-screen__header";
  const title = document.createElement("h1");
  title.className = "launch-screen__title";
  title.textContent = APP_TITLE;
  const intro = document.createElement("p");
  intro.className = "launch-screen__intro";
  const introText = (): string =>
    t(
      "launchScreen.intro",
      "Inspect the sprites, palettes, animations and states of any MUGEN or Ikemen GO character.",
    );
  intro.textContent = introText();
  header.append(title, intro);

  const input = document.createElement("div");
  renderCharacterFileInput(input, {
    onLoaded: options.onLoaded,
    bridgeOptions: options.bridgeOptions,
  });

  const features = document.createElement("ul");
  features.className = "launch-screen__features";
  const featureItems = FEATURES.map((feature) => {
    const item = document.createElement("li");
    item.className = "launch-screen__feature";
    const name = document.createElement("strong");
    const text = document.createElement("span");
    item.append(name, text);
    features.appendChild(item);
    return { feature, name, text };
  });
  const renderFeatures = (): void => {
    for (const { feature, name, text } of featureItems) {
      name.textContent = t(feature.sectionKey, feature.sectionDefault);
      text.textContent = `: ${t(`launchScreen.features.${feature.id}`, feature.textDefault)}`;
    }
  };
  renderFeatures();

  card.append(header, input, features);
  frame.append(chrome, card);
  root.appendChild(frame);

  currentUnsubscribeLocaleChange = onLocaleChange(() => {
    intro.textContent = introText();
    renderFeatures();
  });
}
