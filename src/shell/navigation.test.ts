import { describe, expect, it, vi } from "vitest";
import {
  LINK_SLOT,
  type SectionNavigation,
  createLink,
  hashOf,
  parseHash,
  sentenceWithLinks,
} from "./navigation.ts";

describe("hashOf and parseHash", () => {
  it("write where a target is in the address, and read it back", () => {
    const cases = [
      [{ section: "sounds", group: 11, sample: 1 }, "#sounds/11,1"],
      [{ section: "animation", number: 200 }, "#animation/200"],
      [{ section: "commands", state: -2 }, "#commands/-2"],
      [{ section: "sprites", group: 0, image: 5 }, "#sprites/0,5"],
    ] as const;
    for (const [target, hash] of cases) {
      expect(hashOf(target)).toBe(hash);
      expect(parseHash(hash)).toEqual(target);
    }
  });

  it("reads a section alone, and nothing from an address that says nothing known", () => {
    expect(parseHash("#sounds")).toEqual({ section: "sounds" });
    expect(parseHash("#characteristics")).toEqual({
      section: "characteristics",
    });
    expect(parseHash("")).toBeNull();
    expect(parseHash("#nothing/1")).toBeNull();
    expect(parseHash("#sounds/x,y")).toBeNull();
    expect(parseHash("#animation/")).toBeNull();
  });
});

function navigation(can: boolean): SectionNavigation & { opened: unknown[] } {
  const opened: unknown[] = [];
  return {
    opened,
    canOpen: () => can,
    open: (target, from) => {
      opened.push([target, from]);
    },
    onChange: () => () => undefined,
  };
}

describe("createLink", () => {
  it("is a link to the address of the target, when there is something behind it", () => {
    const link = createLink(
      navigation(true),
      { section: "sounds", group: 11, sample: 1 },
      "11, 1",
      "commands:sound:11,1",
    );
    expect(link.tagName.toLowerCase()).toBe("a");
    expect(link.getAttribute("href")).toBe("#sounds/11,1");
    expect(link.textContent).toBe("11, 1");
    expect(link.dataset.focusKey).toBe("commands:sound:11,1");
  });

  it("opens the target on a click, saying where the click was, instead of following the address itself", () => {
    const nav = navigation(true);
    const link = createLink(
      nav,
      { section: "commands", state: 200 },
      "State 200",
      "k",
    );
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(nav.opened).toEqual([[{ section: "commands", state: 200 }, "k"]]);
  });

  it("leaves a click with Ctrl, Cmd, Shift or the middle button to the browser", () => {
    const nav = navigation(true);
    const link = createLink(
      nav,
      { section: "commands", state: 200 },
      "200",
      "k",
    );
    for (const init of [
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { button: 1 },
    ]) {
      const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ...init,
      });
      link.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(nav.opened).toEqual([]);
  });

  it("is plain text when nothing is behind the name", () => {
    const link = createLink(
      navigation(false),
      { section: "commands", state: 9999 },
      "State 9999",
      "k",
    );
    expect(link.tagName.toLowerCase()).toBe("span");
    expect(link.textContent).toBe("State 9999");
    expect(link.hasAttribute("href")).toBe(false);
  });

  it("is plain text when the section was given no navigation", () => {
    const link = createLink(
      undefined,
      { section: "animation", number: 1 },
      "Animation 1",
      "k",
    );
    expect(link.tagName.toLowerCase()).toBe("span");
  });

  it("asks again, whenever it is asked, whether it can open the target", () => {
    const canOpen = vi.fn(() => true);
    createLink(
      { canOpen, open: () => undefined, onChange: () => () => undefined },
      { section: "animation", number: 1 },
      "1",
      "k",
    );
    expect(canOpen).toHaveBeenCalledWith({ section: "animation", number: 1 });
  });
});

describe("sentenceWithLinks", () => {
  function render(fragment: DocumentFragment): string {
    const holder = document.createElement("p");
    holder.append(fragment);
    return holder.textContent ?? "";
  }

  it("puts the names, joined, where the translated sentence has them", () => {
    const a = document.createElement("a");
    a.textContent = "200";
    const b = document.createElement("span");
    b.textContent = "400";
    const fragment = sentenceWithLinks(
      `Played by states ${LINK_SLOT}.`,
      [a, b],
      ", ",
    );
    expect(render(fragment)).toBe("Played by states 200, 400.");
    const holder = document.createElement("p");
    holder.append(sentenceWithLinks(`Played by ${LINK_SLOT}.`, [a], ", "));
    expect(holder.querySelector("a")).toBe(a);
  });

  it("works wherever the language puts them, and for a sentence that ends with them", () => {
    const a = document.createElement("span");
    a.textContent = "5";
    expect(
      render(sentenceWithLinks(`${LINK_SLOT} joue ce son`, [a], ", ")),
    ).toBe("5 joue ce son");
    expect(render(sentenceWithLinks(`Sons : ${LINK_SLOT}`, [a], "; "))).toBe(
      "Sons : 5",
    );
  });

  it("keeps the sentence as it is when it has no place for them", () => {
    const a = document.createElement("span");
    a.textContent = "5";
    expect(render(sentenceWithLinks("Nothing here", [a], ", "))).toBe(
      "Nothing here",
    );
  });

  it("names what a link opens, not just the number it shows", () => {
    const navigation = {
      canOpen: () => true,
      open: vi.fn(),
      onChange: () => () => undefined,
    };
    const names = [
      createLink(navigation, { section: "commands", state: 200 }, "200", "a"),
      createLink(navigation, { section: "animation", number: 5 }, "5", "b"),
      createLink(
        navigation,
        { section: "sounds", group: 5, sample: 0 },
        "5, 0",
        "c",
      ),
      createLink(
        navigation,
        { section: "sprites", group: 0, image: 3 },
        "0, 3",
        "d",
      ),
    ].map((link) => link.getAttribute("aria-label"));
    expect(names).toEqual([
      "State 200",
      "Animation 5",
      "Sound 5, 0",
      "Sprite 0, 3",
    ]);
  });
});
