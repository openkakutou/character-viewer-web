// The animations of a character as a searchable list: a search field above
// groups of rows, one row per animation. The usual names MUGEN gives its
// reserved numbers make the first groups (animation-names.ts); every other
// number falls in the group of its hundred. A row says which states play the
// animation when the data tells (animation-states.ts). The search takes the
// start of the number, of a word of the name or of a state number, every
// word typed having to match. The list is one tab stop for the arrow keys
// (list-navigation.ts); Enter in the search field chooses the first match.
import { attachListNavigation } from "@openkakutou/web-ui-kit";
import { t } from "../i18n/i18n.ts";
import type { Animation, StateDef } from "../wasm/types.ts";
import {
  type ReservedGroup,
  animationBlock,
  animationName,
  reservedAnimation,
} from "./animation-names.ts";
import { statesByAnimation } from "./animation-states.ts";

/** What the search looks at in an animation. */
export interface SearchableAnimation {
  number: number;
  name: string | undefined;
  states: readonly number[];
}

/** The states a row names one by one: the others are counted. */
const STATES_SHOWN = 3;

/**
 * A search opens the groups that have a match, in order, until this many
 * matching rows are showing: the others stay one click away. Bounds what a
 * short query ("2" on a character with 1600 animations) makes the page draw.
 */
const SEARCH_ROWS_OPENED = 100;

const GROUP_ORDER: readonly ReservedGroup[] = [
  "stance",
  "jump",
  "run",
  "guard",
  "match",
  "hit",
  "fall",
];

const GROUP_LABELS: Record<ReservedGroup, { key: string; english: string }> = {
  stance: { key: "animationList.group.stance", english: "Stance and walking" },
  jump: { key: "animationList.group.jump", english: "Jumping" },
  run: { key: "animationList.group.run", english: "Running and hopping" },
  guard: { key: "animationList.group.guard", english: "Guarding" },
  match: {
    key: "animationList.group.match",
    english: "Match start, end and continue",
  },
  hit: { key: "animationList.group.hit", english: "Being hit" },
  fall: {
    key: "animationList.group.fall",
    english: "Falling, lying down and dizzy",
  },
};

/** Lower case without accents, so "etourdi" finds "Étourdi". */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function wordsOfText(text: string): string[] {
  return fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "");
}

function searchWords(entry: SearchableAnimation): string[] {
  const words = [String(entry.number)];
  if (entry.name !== undefined) words.push(...wordsOfText(entry.name));
  if (entry.states.length > 0) {
    words.push(...wordsOfText(t("animationList.stateWord", "state")));
    words.push(...entry.states.map(String));
  }
  return words;
}

function queryWords(query: string): string[] {
  return wordsOfText(query);
}

function wordsMatch(
  words: readonly string[],
  typed: readonly string[],
): boolean {
  return typed.every((word) =>
    words.some((candidate) => candidate.startsWith(word)),
  );
}

/** Whether an animation answers a search: every word typed starts a word of its number, its name or its states. */
export function matchesQuery(
  entry: SearchableAnimation,
  query: string,
): boolean {
  return wordsMatch(searchWords(entry), queryWords(query));
}

export interface AnimationListOptions {
  animations: readonly Animation[];
  stateDefs: readonly StateDef[];
  /** The animation shown at the start: its row is marked and its group open. */
  selected: number;
  onSelect: (number: number) => void;
}

export interface AnimationListHandle {
  element: HTMLElement;
  /** Marks an animation chosen from outside and opens its group. */
  select(number: number): void;
  /**
   * `select`, then puts the row in sight and the focus on it, clearing a
   * search that hides it. False when the list holds no such animation.
   */
  reveal(number: number): boolean;
  /** Writes every text again in the current language. */
  retranslate(): void;
}

interface Entry {
  number: number;
  states: number[];
  groupId: string;
  row: HTMLElement;
  nameSpan: HTMLElement;
  statesSpan: HTMLElement;
  name: string | undefined;
  words: string[];
  matched: boolean;
}

interface Group {
  id: string;
  wrapper: HTMLElement;
  toggle: HTMLElement;
  labelSpan: HTMLElement;
  countSpan: HTMLElement;
  items: HTMLElement;
  entries: Entry[];
  label: () => string;
}

function statesText(states: readonly number[]): string {
  if (states.length === 0) return "";
  const shown = states.slice(0, STATES_SHOWN).join(", ");
  if (states.length === 1) {
    return t("animationList.stateOne", "State {{states}}", { states: shown });
  }
  if (states.length <= STATES_SHOWN) {
    return t("animationList.stateMany", "States {{states}}", { states: shown });
  }
  return t("animationList.stateMore", "States {{states}} and {{count}} more", {
    states: shown,
    count: String(states.length - STATES_SHOWN),
  });
}

export function createAnimationList(
  options: AnimationListOptions,
): AnimationListHandle {
  const states = statesByAnimation(options.stateDefs);
  const sorted = [...options.animations].sort((a, b) => a.number - b.number);

  const element = document.createElement("div");
  element.className = "animation-list";

  const search = document.createElement("wuik-text-input");
  search.className = "animation-list__search";
  search.setAttribute("type", "search");

  const count = document.createElement("p");
  count.className = "animation-list__count";
  count.setAttribute("role", "status");

  const groupsRoot = document.createElement("div");
  groupsRoot.className = "animation-list__groups";
  groupsRoot.setAttribute("role", "group");

  const empty = document.createElement("wuik-empty-state");
  empty.className = "animation-list__empty";
  empty.setAttribute("heading", t("animationList.emptyHeading", "No match"));
  empty.hidden = true;

  element.append(search, count, groupsRoot, empty);

  const entries: Entry[] = [];
  const groups: Group[] = [];
  const groupById = new Map<string, Group>();
  const entryByNumber = new Map<number, Entry>();

  function groupFor(number: number): Group {
    const reserved = reservedAnimation(number);
    let id: string;
    let label: () => string;
    if (reserved !== undefined) {
      const known = GROUP_LABELS[reserved.group];
      id = reserved.group;
      label = () => t(known.key, known.english);
    } else {
      const block = animationBlock(number);
      id = `block-${block.from}`;
      label = () =>
        t("animationList.group.block", "{{from}} to {{to}}", {
          from: String(block.from),
          to: String(block.to),
        });
    }
    const existing = groupById.get(id);
    if (existing !== undefined) return existing;

    const wrapper = document.createElement("div");
    wrapper.className = "animation-list__group";
    const toggle = document.createElement("wuik-list-row");
    toggle.className = "animation-list__group-toggle";
    toggle.setAttribute("expandable", "");
    toggle.setAttribute("heading-level", "3");
    const labelSpan = document.createElement("span");
    labelSpan.className = "animation-list__group-label";
    const countSpan = document.createElement("span");
    countSpan.className = "animation-list__group-count";
    toggle.append(labelSpan, " ", countSpan);
    // Typing in the list looks for the label, not the count.
    const items = document.createElement("div");
    items.className = "animation-list__group-items";
    wrapper.append(toggle, items);
    const group: Group = {
      id,
      wrapper,
      toggle,
      labelSpan,
      countSpan,
      items,
      entries: [],
      label,
    };
    groupById.set(id, group);
    groups.push(group);
    toggle.addEventListener("click", () => toggleGroup(group));
    return group;
  }

  for (const animation of sorted) {
    const group = groupFor(animation.number);
    const row = document.createElement("wuik-list-row");
    row.className = "animation-list__row";
    row.dataset.number = String(animation.number);
    const numberSpan = document.createElement("span");
    numberSpan.className = "animation-list__number";
    numberSpan.textContent = String(animation.number);
    const nameSpan = document.createElement("span");
    nameSpan.className = "animation-list__name";
    const statesSpan = document.createElement("span");
    statesSpan.className = "animation-list__states";
    row.append(numberSpan, " ", nameSpan, " ", statesSpan);
    const entry: Entry = {
      number: animation.number,
      states: states.get(animation.number) ?? [],
      groupId: group.id,
      row,
      nameSpan,
      statesSpan,
      name: undefined,
      words: [],
      matched: true,
    };
    row.addEventListener("click", () => choose(entry.number));
    group.entries.push(entry);
    group.items.appendChild(row);
    entries.push(entry);
    entryByNumber.set(entry.number, entry);
  }

  // Named groups first, in the documentation's order, then the hundreds.
  const rank = (group: Group): number => {
    const index = GROUP_ORDER.indexOf(group.id as ReservedGroup);
    if (index >= 0) return index - GROUP_ORDER.length;
    return Number(group.id.replace("block-", ""));
  };
  groups.sort((a, b) => rank(a) - rank(b));
  for (const group of groups) groupsRoot.appendChild(group.wrapper);

  let query = "";
  let selected = options.selected;
  /** Groups the user opened while browsing. */
  const openWhenBrowsing = new Set<string>();
  /** Groups a search opened by itself, within SEARCH_ROWS_OPENED rows. */
  const openBySearch = new Set<string>();
  /** Groups the user opened or closed while searching; forgotten when the search changes. */
  const manual = new Map<string, boolean>();
  const selectedEntry = entryByNumber.get(selected);
  if (selectedEntry !== undefined) openWhenBrowsing.add(selectedEntry.groupId);

  function isSearching(): boolean {
    return query.trim() !== "";
  }

  function matchedIn(group: Group): number {
    return group.entries.filter((entry) => entry.matched).length;
  }

  function isOpen(group: Group): boolean {
    if (!isSearching()) return openWhenBrowsing.has(group.id);
    const chosen = manual.get(group.id);
    if (chosen !== undefined) return chosen;
    return openBySearch.has(group.id);
  }

  function chooseGroupsOpenedBySearch(): void {
    openBySearch.clear();
    let rowsOpened = 0;
    for (const group of groups) {
      if (rowsOpened >= SEARCH_ROWS_OPENED) return;
      const matches = matchedIn(group);
      if (matches === 0) continue;
      openBySearch.add(group.id);
      rowsOpened += matches;
    }
  }

  function toggleGroup(group: Group): void {
    const nowOpen = !isOpen(group);
    if (isSearching()) {
      manual.set(group.id, nowOpen);
    } else if (nowOpen) {
      openWhenBrowsing.add(group.id);
    } else {
      openWhenBrowsing.delete(group.id);
    }
    paintGroups();
  }

  function paintGroups(): void {
    const searching = isSearching();
    for (const group of groups) {
      const matches = matchedIn(group);
      const open = isOpen(group);
      group.wrapper.hidden = searching && matches === 0;
      group.items.hidden = !open;
      group.toggle.toggleAttribute("expanded", open);
      group.countSpan.textContent = `(${searching ? matches : group.entries.length})`;
      // A closed group's rows are brought up to date when it opens.
      if (open) syncRows(group);
    }
  }

  function syncRows(group: Group): void {
    for (const entry of group.entries) {
      const hidden = !entry.matched;
      if (entry.row.hidden !== hidden) entry.row.hidden = hidden;
    }
  }

  function paintCount(): void {
    const shown = entries.filter((entry) => entry.matched).length;
    if (isSearching()) {
      count.textContent = t(
        "animationList.countFiltered",
        "Animations: {{shown}} of {{total}}",
        { shown: String(shown), total: String(entries.length) },
      );
    } else {
      count.textContent = t("animationList.count", "Animations: {{total}}", {
        total: String(entries.length),
      });
    }
    empty.hidden = !(isSearching() && shown === 0);
    empty.setAttribute("heading", t("animationList.emptyHeading", "No match"));
    empty.textContent = t(
      "animationList.empty",
      "No animation matches \u201C{{query}}\u201D.",
      { query: query.trim() },
    );
  }

  function filter(): void {
    const typed = queryWords(query);
    for (const entry of entries) {
      entry.matched = wordsMatch(entry.words, typed);
    }
    chooseGroupsOpenedBySearch();
    paintGroups();
    paintCount();
  }

  function paintSelection(): void {
    for (const entry of entries) {
      entry.row.toggleAttribute("selected", entry.number === selected);
      if (entry.number === selected) {
        entry.row.setAttribute("aria-current", "true");
      } else {
        entry.row.removeAttribute("aria-current");
      }
    }
  }

  function choose(number: number): void {
    selected = number;
    paintSelection();
    options.onSelect(number);
  }

  function paintTexts(): void {
    search.setAttribute(
      "label",
      t("animationList.searchLabel", "Find an animation"),
    );
    search.setAttribute(
      "placeholder",
      t("animationList.searchPlaceholder", "Number, name or state"),
    );
    groupsRoot.setAttribute(
      "aria-label",
      t("animationList.listLabel", "Animations by group"),
    );
    for (const entry of entries) {
      entry.name = animationName(entry.number);
      entry.nameSpan.textContent = entry.name ?? "";
      const states = statesText(entry.states);
      entry.statesSpan.textContent = states;
      // The kit's second text of a row, only when there is one: it makes the row taller.
      entry.statesSpan.slot = states === "" ? "" : "secondary";
      entry.words = searchWords(entry);
    }
    for (const group of groups) {
      group.labelSpan.textContent = group.label();
      group.toggle.dataset.typeahead = group.labelSpan.textContent;
    }
    filter();
  }

  search.addEventListener("wuik-input", (event) => {
    query = (event as CustomEvent<{ value: string }>).detail.value;
    manual.clear();
    filter();
  });

  search.addEventListener("keydown", (event) => {
    const key = (event as KeyboardEvent).key;
    const first = entries.find(
      (entry) => entry.matched && !isHiddenByGroup(entry),
    );
    if (first === undefined) return;
    if (key === "Enter") {
      event.preventDefault();
      choose(first.number);
    } else if (key === "ArrowDown") {
      event.preventDefault();
      first.row.focus();
    }
  });

  function isHiddenByGroup(entry: Entry): boolean {
    const group = groupById.get(entry.groupId);
    if (group === undefined) return true;
    return group.wrapper.hidden || group.items.hidden;
  }

  attachListNavigation(groupsRoot, {
    preferredRow: () => entryByNumber.get(selected)?.row ?? null,
  });
  paintTexts();
  paintSelection();

  return {
    element,
    select(number) {
      const entry = entryByNumber.get(number);
      if (entry === undefined) return;
      openWhenBrowsing.add(entry.groupId);
      manual.set(entry.groupId, true);
      selected = number;
      paintGroups();
      paintSelection();
    },
    reveal(number) {
      const entry = entryByNumber.get(number);
      if (entry === undefined) return false;
      if (isSearching() && !entry.matched) {
        query = "";
        search.setAttribute("value", "");
        manual.clear();
        filter();
      }
      openWhenBrowsing.add(entry.groupId);
      manual.set(entry.groupId, true);
      selected = number;
      paintGroups();
      paintSelection();
      entry.row.scrollIntoView?.({ block: "nearest" });
      entry.row.focus();
      return true;
    },
    retranslate: paintTexts,
  };
}
