// What one section can ask of another: to open a state, an animation, a sound
// or a sprite it names (item 034). A name with something behind it is a link
// (a real `<a>` with the address of what it opens, so that it can be copied or
// opened in a tab); a name with nothing behind it (a state no file defines, a
// sound of the engine's common set) stays plain text.

import { t } from "../i18n/i18n.ts";

export type SectionId =
  | "characteristics"
  | "palette"
  | "sprites"
  | "animation"
  | "inGamePreview"
  | "commands"
  | "sounds"
  | "checks";

export type NavTarget =
  | { section: "animation"; number: number }
  | { section: "sounds"; group: number; sample: number }
  | { section: "commands"; state: number }
  | { section: "sprites"; group: number; image: number };

/** A section, or a thing in a section: where the address says one is. */
export type Location = NavTarget | { section: SectionId };

export interface SectionNavigation {
  /** Whether there is something behind the target to open. */
  canOpen(target: NavTarget): boolean;
  /** Opens the target; `from` names the link clicked (its `data-focus-key`), so that Back can put the focus on it again. */
  open(target: NavTarget, from: string): void;
  /** Called when what can be opened changes (the sounds were listed); returns the way to stop. */
  onChange(listener: () => void): () => void;
}

export const SECTION_IDS: readonly SectionId[] = [
  "characteristics",
  "palette",
  "sprites",
  "animation",
  "inGamePreview",
  "commands",
  "sounds",
  "checks",
];

export function hashOf(target: NavTarget): string {
  switch (target.section) {
    case "animation":
      return `#animation/${target.number}`;
    case "sounds":
      return `#sounds/${target.group},${target.sample}`;
    case "commands":
      return `#commands/${target.state}`;
    case "sprites":
      return `#sprites/${target.group},${target.image}`;
  }
}

function integer(text: string): number | null {
  return /^-?\d+$/.test(text) ? Number(text) : null;
}

function pair(text: string): [number, number] | null {
  const parts = text.split(",");
  if (parts.length !== 2) return null;
  const first = integer(parts[0] ?? "");
  const second = integer(parts[1] ?? "");
  if (first === null || second === null) return null;
  return [first, second];
}

/** What an address says: a section, a thing in a section, or nothing known. */
export function parseHash(hash: string): Location | null {
  const text = hash.replace(/^#/, "");
  if (text === "") return null;
  const [name = "", rest] = text.split("/", 2);
  const section = SECTION_IDS.find((id) => id === name);
  if (section === undefined) return null;
  if (rest === undefined) return { section };

  if (section === "animation") {
    const number = integer(rest);
    return number === null ? null : { section, number };
  }
  if (section === "commands") {
    const state = integer(rest);
    return state === null ? null : { section, state };
  }
  const numbers = pair(rest);
  if (numbers === null) return null;
  if (section === "sounds") {
    return { section, group: numbers[0], sample: numbers[1] };
  }
  if (section === "sprites") {
    return { section, group: numbers[0], image: numbers[1] };
  }
  return null;
}

/**
 * A name that leads to its target when something is behind it (a link the
 * browser can also open in a tab), else the same text, plain. `focusKey`
 * identifies the link in its section, for the focus to come back to it.
 */
/** What a link opens, for the one who does not see the page: a bare "200" or "5, 0" says nothing out of its sentence. */
function accessibleName(target: NavTarget): string {
  switch (target.section) {
    case "animation":
      return t("shell.linkAnimation", "Animation {{number}}", {
        number: String(target.number),
      });
    case "sounds":
      return t("shell.linkSound", "Sound {{group}}, {{sample}}", {
        group: String(target.group),
        sample: String(target.sample),
      });
    case "commands":
      return t("shell.linkState", "State {{number}}", {
        number: String(target.state),
      });
    case "sprites":
      return t("shell.linkSprite", "Sprite {{group}}, {{image}}", {
        group: String(target.group),
        image: String(target.image),
      });
  }
}

export function createLink(
  navigation: SectionNavigation | undefined,
  target: NavTarget,
  label: string,
  focusKey: string,
): HTMLElement {
  if (navigation === undefined || !navigation.canOpen(target)) {
    const text = document.createElement("span");
    text.textContent = label;
    return text;
  }
  const link = document.createElement("a");
  link.className = "section-link";
  link.href = hashOf(target);
  link.textContent = label;
  link.setAttribute("aria-label", accessibleName(target));
  link.dataset.focusKey = focusKey;
  link.addEventListener("click", (event) => {
    const plain =
      event.button === 0 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.altKey;
    if (!plain) return;
    event.preventDefault();
    navigation.open(target, focusKey);
  });
  return link;
}

/**
 * Where a translated sentence has its names: translate with `LINK_SLOT` as the
 * value of the placeholder, then give the sentence and the names (links or
 * plain text) to `sentenceWithLinks`, which puts them, joined, in its place.
 * Whatever the language puts around them stays around them.
 */
export const LINK_SLOT = "\u2063";

export function sentenceWithLinks(
  sentence: string,
  items: readonly Node[],
  separator: string,
): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const at = sentence.indexOf(LINK_SLOT);
  if (at < 0) {
    fragment.append(sentence);
    return fragment;
  }
  fragment.append(sentence.slice(0, at));
  items.forEach((item, index) => {
    if (index > 0) fragment.append(separator);
    fragment.append(item);
  });
  fragment.append(sentence.slice(at + LINK_SLOT.length));
  return fragment;
}
