// Takes the user from a name in one section to the thing it names in another,
// and back (item 034). A jump is a history entry: the entry the user was on is
// given the section and the link clicked (so that Back puts the focus on it
// again), the new one has the target; the address says where one is
// (`#sounds/11,1`). The browser's Back and Alt+Left do the rest through
// `popstate`.
import {
  type Location,
  type NavTarget,
  type SectionId,
  type SectionNavigation,
  hashOf,
  parseHash,
} from "./navigation.ts";

/** What the router needs of a section. */
export interface RoutedSection {
  /** The section's content: where a link to put the focus back on is looked for. */
  root: HTMLElement;
  has(target: NavTarget): boolean;
  show(target: NavTarget): void;
}

export interface SectionRouterOptions {
  selectSection(id: SectionId): void;
  currentSection(): SectionId;
  section(id: SectionId): RoutedSection;
}

export interface SectionRouter {
  navigation: SectionNavigation;
  /** Opens what the address names, and listens to the history. */
  start(): void;
  stop(): void;
  /** The user chose a section by hand: the address says so. */
  sectionChanged(id: SectionId): void;
  /** What can be opened changed: links are asked again. */
  changed(): void;
}

interface HistoryState {
  section: SectionId;
  target?: NavTarget;
  focusKey?: string;
}

function isHistoryState(value: unknown): value is HistoryState {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { section?: unknown }).section === "string"
  );
}

export function createSectionRouter(
  options: SectionRouterOptions,
): SectionRouter {
  const listeners = new Set<() => void>();
  let listening = false;
  let stopped = false;

  function focusBack(id: SectionId, focusKey: string | undefined): void {
    const { root } = options.section(id);
    if (focusKey !== undefined) {
      const link = [
        ...root.querySelectorAll<HTMLElement>("[data-focus-key]"),
      ].find((candidate) => candidate.dataset.focusKey === focusKey);
      if (link !== undefined) {
        link.focus();
        return;
      }
    }
    const header = root.querySelector<
      HTMLElement & { focusHeading?: () => void }
    >("wuik-section-header");
    header?.focusHeading?.();
  }

  function go(location: Location, focusKey?: string): void {
    options.selectSection(location.section);
    if ("group" in location || "number" in location || "state" in location) {
      options.section(location.section).show(location as NavTarget);
    } else {
      focusBack(location.section, focusKey);
    }
  }

  function onPopState(event: PopStateEvent): void {
    if (isHistoryState(event.state)) {
      if (event.state.target !== undefined) {
        go(event.state.target);
      } else {
        go({ section: event.state.section }, event.state.focusKey);
      }
      return;
    }
    const location = parseHash(window.location.hash);
    if (location !== null) go(location);
  }

  const navigation: SectionNavigation = {
    canOpen(target) {
      return options.section(target.section).has(target);
    },
    open(target, from) {
      const here = options.currentSection();
      window.history.replaceState(
        { section: here, focusKey: from } satisfies HistoryState,
        "",
        `#${here}`,
      );
      window.history.pushState(
        { section: target.section, target } satisfies HistoryState,
        "",
        hashOf(target),
      );
      go(target);
    },
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  return {
    navigation,
    start() {
      // A shell drawn again stopped this router before its first tick.
      if (stopped) return;
      if (!listening) {
        window.addEventListener("popstate", onPopState);
        listening = true;
      }
      const location = parseHash(window.location.hash);
      if (location !== null) go(location);
    },
    stop() {
      stopped = true;
      window.removeEventListener("popstate", onPopState);
      listening = false;
    },
    sectionChanged(id) {
      window.history.replaceState(
        { section: id } satisfies HistoryState,
        "",
        `#${id}`,
      );
    },
    changed() {
      for (const listener of listeners) listener();
    },
  };
}
