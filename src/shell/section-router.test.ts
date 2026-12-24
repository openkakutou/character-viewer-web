import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NavTarget, SectionId } from "./navigation.ts";
import { createSectionRouter } from "./section-router.ts";

interface Fake {
  roots: Record<string, HTMLElement>;
  shown: NavTarget[];
  selected: SectionId[];
  current: SectionId;
  has: (target: NavTarget) => boolean;
}

function setup(has: (target: NavTarget) => boolean = () => true) {
  const fake: Fake = {
    roots: {},
    shown: [],
    selected: [],
    current: "characteristics",
    has,
  };
  for (const id of [
    "characteristics",
    "animation",
    "commands",
    "sounds",
    "sprites",
  ]) {
    const root = document.createElement("div");
    root.innerHTML = "<wuik-section-header></wuik-section-header>";
    document.body.append(root);
    fake.roots[id] = root;
  }
  const router = createSectionRouter({
    selectSection: (id) => {
      fake.selected.push(id);
      fake.current = id;
    },
    currentSection: () => fake.current,
    section: (id) => ({
      root: fake.roots[id] ?? document.createElement("div"),
      has: (target) => fake.has(target),
      show: (target) => {
        fake.shown.push(target);
      },
    }),
  });
  return { fake, router };
}

beforeEach(() => {
  document.body.replaceChildren();
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("createSectionRouter", () => {
  it("opens the section of a target, shows it there, and puts it in the address", () => {
    const { fake, router } = setup();
    router.navigation.open({ section: "sounds", group: 11, sample: 1 }, "k");
    expect(fake.selected).toEqual(["sounds"]);
    expect(fake.shown).toEqual([{ section: "sounds", group: 11, sample: 1 }]);
    expect(window.location.hash).toBe("#sounds/11,1");
    router.stop();
  });

  it("goes Back, with the browser's own history, to the section and the link one clicked", async () => {
    const { fake, router } = setup();
    router.start();
    const link = document.createElement("a");
    link.href = "#commands/200";
    link.dataset.focusKey = "animation:state:200";
    fake.roots.animation?.append(link);
    fake.current = "animation";
    window.history.replaceState({ section: "animation" }, "", "#animation");

    router.navigation.open(
      { section: "commands", state: 200 },
      "animation:state:200",
    );
    expect(fake.current).toBe("commands");
    expect(window.location.hash).toBe("#commands/200");

    window.history.back();
    await vi.waitFor(() => expect(fake.current).toBe("animation"));
    expect(window.location.hash).toBe("#animation");
    expect(document.activeElement).toBe(link);
    router.stop();
  });

  it("returns the focus to the link on a popstate, through the state the entry holds", () => {
    const { fake, router } = setup();
    router.start();
    const link = document.createElement("a");
    link.href = "#commands/200";
    link.dataset.focusKey = "animation:state:200";
    fake.roots.animation?.append(link);
    fake.current = "animation";

    window.dispatchEvent(
      new PopStateEvent("popstate", {
        state: { section: "animation", focusKey: "animation:state:200" },
      }),
    );
    expect(fake.selected.at(-1)).toBe("animation");
    expect(document.activeElement).toBe(link);
    router.stop();
  });

  it("falls back to the heading of the section when the link is no longer there", () => {
    const { fake, router } = setup();
    router.start();
    const heading = fake.roots.animation?.querySelector(
      "wuik-section-header",
    ) as HTMLElement & {
      focusHeading?: () => void;
    };
    heading.focusHeading = vi.fn();
    window.dispatchEvent(
      new PopStateEvent("popstate", {
        state: { section: "animation", focusKey: "gone" },
      }),
    );
    expect(heading.focusHeading).toHaveBeenCalled();
    router.stop();
  });

  it("shows the target a popstate leads to when its entry holds one", () => {
    const { fake, router } = setup();
    router.start();
    window.dispatchEvent(
      new PopStateEvent("popstate", {
        state: {
          section: "commands",
          target: { section: "commands", state: 200 },
        },
      }),
    );
    expect(fake.selected.at(-1)).toBe("commands");
    expect(fake.shown).toEqual([{ section: "commands", state: 200 }]);
    router.stop();
  });

  it("reads the address when an entry holds no state, as for a pasted address", () => {
    const { fake, router } = setup();
    router.start();
    window.history.replaceState(null, "", "#sounds/5,0");
    window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
    expect(fake.selected.at(-1)).toBe("sounds");
    expect(fake.shown).toEqual([{ section: "sounds", group: 5, sample: 0 }]);
    router.stop();
  });

  it("opens, at the start, what the address names", () => {
    window.history.replaceState(null, "", "#animation/200");
    const { fake, router } = setup();
    router.start();
    expect(fake.selected).toEqual(["animation"]);
    expect(fake.shown).toEqual([{ section: "animation", number: 200 }]);
    router.stop();
  });

  it("ignores an address that names nothing", () => {
    window.history.replaceState(null, "", "#whatever");
    const { fake, router } = setup();
    router.start();
    expect(fake.selected).toEqual([]);
    router.stop();
  });

  it("puts only the section in the address when the user changes sections", () => {
    const { router } = setup();
    router.sectionChanged("sounds");
    expect(window.location.hash).toBe("#sounds");
    router.stop();
  });

  it("asks the section whether something can be opened", () => {
    const { router } = setup((target) => target.section === "sounds");
    expect(
      router.navigation.canOpen({ section: "sounds", group: 1, sample: 1 }),
    ).toBe(true);
    expect(router.navigation.canOpen({ section: "commands", state: 1 })).toBe(
      false,
    );
    router.stop();
  });

  it("tells those who listen that what can be opened changed", () => {
    const { router } = setup();
    const listener = vi.fn();
    const stop = router.navigation.onChange(listener);
    router.changed();
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    router.changed();
    expect(listener).toHaveBeenCalledTimes(1);
    router.stop();
  });

  it("stops listening to the history once stopped", () => {
    const { fake, router } = setup();
    router.start();
    router.stop();
    window.dispatchEvent(
      new PopStateEvent("popstate", { state: { section: "sounds" } }),
    );
    expect(fake.selected).toEqual([]);
  });

  it("does not start once stopped, as a shell drawn again has stopped the one before it", () => {
    window.history.replaceState(null, "", "#animation/200");
    const { fake, router } = setup();
    router.stop();
    router.start();
    expect(fake.selected).toEqual([]);
    window.dispatchEvent(
      new PopStateEvent("popstate", { state: { section: "sounds" } }),
    );
    expect(fake.selected).toEqual([]);
  });
});
