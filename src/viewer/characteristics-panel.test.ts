import { afterEach, describe, expect, it, vi } from "vitest";
import {
  resetPreferencesForTests,
  setBeginnerMode,
} from "../preferences/preferences.ts";
import type { SectionNavigation } from "../shell/navigation.ts";
import type {
  Animation,
  CharacterData,
  SpriteGroup,
  StateDef,
  StateFileReport,
} from "../wasm/types.ts";
import { renderCharacteristicsPanel } from "./characteristics-panel.ts";

function animation(number: number): Animation {
  return { number, frames: [], loopStart: 0 };
}

function spriteGroup(index: number, spriteCount: number): SpriteGroup {
  return {
    index,
    sprites: Array.from({ length: spriteCount }, (_, i) => ({
      group: index,
      image: i,
      width: 1,
      height: 1,
      axisX: 0,
      axisY: 0,
      palette: 0,
    })),
  };
}

function stateDef(number: number): StateDef {
  return {
    number,
    type: "S",
    moveType: "I",
    physics: "S",
    anim: number,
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
  };
}

function characterWith(overrides: Partial<CharacterData>): CharacterData {
  return {
    name: "Test Character",
    animations: [],
    sprites: [],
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
    ...overrides,
  };
}

/** The section's `<wuik-section-header>`: its heading is the character's name. */
function headerOf(root: HTMLElement): Element | null {
  return root.querySelector("wuik-section-header");
}

describe("renderCharacteristicsPanel", () => {
  it("displays the name, animation count, total sprite count, and sorted state numbers for a real character", () => {
    const root = document.createElement("div");
    const character = characterWith({
      name: "Bardock",
      animations: [animation(0), animation(100), animation(200)],
      sprites: [spriteGroup(0, 5), spriteGroup(1, 0), spriteGroup(2, 3)],
      stateDefs: [stateDef(200), stateDef(0), stateDef(52)],
    });

    renderCharacteristicsPanel(root, character);

    expect(headerOf(root)?.getAttribute("heading")).toBe("Bardock");
    const animCount = root.querySelector(
      ".characteristics-panel__stat--animations dd",
    );
    expect(animCount?.textContent).toBe("3");
    const spriteCount = root.querySelector(
      ".characteristics-panel__stat--sprites dd",
    );
    // 5 + 0 + 3 = 8 individual sprites across all groups, not 3 groups.
    expect(spriteCount?.textContent).toBe("8");

    const stateItems = Array.from(
      root.querySelectorAll(".characteristics-panel__states-list li"),
    ).map((el) => el.textContent);
    expect(stateItems).toEqual(["0", "52", "200"]);
  });

  it("shows each state number as a wuik-tag", () => {
    const root = document.createElement("div");
    renderCharacteristicsPanel(
      root,
      characterWith({ stateDefs: [stateDef(5), stateDef(0)] }),
    );

    const tags = Array.from(
      root.querySelectorAll(
        ".characteristics-panel__states-list li > wuik-tag",
      ),
    ).map((el) => el.textContent);
    expect(tags).toEqual(["0", "5"]);
  });

  it("makes each state number a link to that state in Commands when it can be opened, and plain text when not", () => {
    const root = document.createElement("div");
    const open = vi.fn();
    const navigation: SectionNavigation = {
      canOpen: (target) => target.section === "commands" && target.state !== 0,
      open,
      onChange: () => () => undefined,
    };
    renderCharacteristicsPanel(
      root,
      characterWith({ stateDefs: [stateDef(200), stateDef(0), stateDef(52)] }),
      { navigation },
    );
    const items = Array.from(
      root.querySelectorAll(".characteristics-panel__states-list li"),
    );
    const links = items.flatMap((item) =>
      Array.from(item.querySelectorAll("a")),
    );
    expect(links.length).toBeGreaterThan(0);
    expect(links.length).toBeLessThan(items.length);
    const first = links[0];
    expect(first?.getAttribute("href")).toBe(`#commands/${first?.textContent}`);
    first?.click();
    expect(open).toHaveBeenCalledWith(
      { section: "commands", state: Number(first?.textContent) },
      expect.any(String),
    );
  });

  it("shows explicit zero counts and an empty-state message for a character with no animations, sprites, or states", () => {
    const root = document.createElement("div");
    const character = characterWith({ name: "Empty Character" });

    renderCharacteristicsPanel(root, character);

    expect(
      root.querySelector(".characteristics-panel__stat--animations dd")
        ?.textContent,
    ).toBe("0");
    expect(
      root.querySelector(".characteristics-panel__stat--sprites dd")
        ?.textContent,
    ).toBe("0");
    expect(
      root.querySelector(".characteristics-panel__states-list"),
    ).toBeNull();
    const emptyMessage = root.querySelector(
      ".characteristics-panel__states-empty",
    );
    expect(emptyMessage?.textContent).toContain("No Statedefs");
  });

  it("stays scannable and complete for a character with a large number of states", () => {
    const root = document.createElement("div");
    const manyStates = Array.from({ length: 150 }, (_, i) => stateDef(i));
    const character = characterWith({ stateDefs: manyStates });

    renderCharacteristicsPanel(root, character);

    const stateItems = root.querySelectorAll(
      ".characteristics-panel__states-list li",
    );
    expect(stateItems).toHaveLength(150);
    const heading = root.querySelector(".characteristics-panel__states h3");
    expect(heading?.textContent).toContain("150");
  });

  it("shows duplicate state numbers as-is rather than silently deduplicating them", () => {
    const root = document.createElement("div");
    const character = characterWith({
      stateDefs: [stateDef(10), stateDef(10), stateDef(5)],
    });

    renderCharacteristicsPanel(root, character);

    const stateItems = Array.from(
      root.querySelectorAll(".characteristics-panel__states-list li"),
    ).map((el) => el.textContent);
    expect(stateItems).toEqual(["5", "10", "10"]);
  });

  it("fully replaces the previous character's data when rendered again for a different character", () => {
    const root = document.createElement("div");
    const first = characterWith({
      name: "Ryu",
      animations: [animation(0)],
      stateDefs: [stateDef(0)],
    });
    const second = characterWith({
      name: "Ken",
      animations: [animation(0), animation(1)],
      stateDefs: [stateDef(1), stateDef(2)],
    });

    renderCharacteristicsPanel(root, first);
    renderCharacteristicsPanel(root, second);

    expect(headerOf(root)?.getAttribute("heading")).toBe("Ken");
    expect(root.querySelectorAll("wuik-section-header")).toHaveLength(1);
    const stateItems = Array.from(
      root.querySelectorAll(".characteristics-panel__states-list li"),
    ).map((el) => el.textContent);
    expect(stateItems).toEqual(["1", "2"]);
  });

  it("renders nothing when no character has been loaded yet", () => {
    const root = document.createElement("div");

    renderCharacteristicsPanel(root, null);

    expect(root.children).toHaveLength(0);
  });

  it("displays the author when present", () => {
    const root = document.createElement("div");
    const character = characterWith({ author: "Jane Doe" });

    renderCharacteristicsPanel(root, character);

    expect(headerOf(root)?.getAttribute("description")).toBe(
      "Author: Jane Doe",
    );
  });

  it("does not render an author line when the author is empty", () => {
    const root = document.createElement("div");
    const character = characterWith({ author: "" });

    renderCharacteristicsPanel(root, character);

    expect(headerOf(root)?.hasAttribute("description")).toBe(false);
  });

  it("does not render an author line when the author is whitespace only", () => {
    const root = document.createElement("div");
    const character = characterWith({ author: "   " });

    renderCharacteristicsPanel(root, character);

    expect(headerOf(root)?.hasAttribute("description")).toBe(false);
  });

  it("names the model of a 3D character among its files, in place of a sprite file it may not have", () => {
    const root = document.createElement("div");
    renderCharacteristicsPanel(
      root,
      characterWith({ animationFile: "hero.air", model: "models/hero.glb" }),
    );
    const entries = Array.from(
      root.querySelectorAll(".characteristics-panel__files-item"),
    ).map((el) => el.textContent);
    expect(entries).toEqual([
      "Model file: hero.glb",
      "Animation file: hero.air",
    ]);
  });

  it("displays referenced file metadata as labeled, basename-only entries", () => {
    const root = document.createElement("div");
    const character = characterWith({
      spriteFile: "kfm.sff",
      animationFile: "characters/kfm/kfmanim.air",
      soundFile: "kfm.snd",
      commandFile: "kfm.cmd",
      constantsFile: "kfm.cns",
      stateFiles: ["kfm1.st", "extra/dir/kfm2.st"],
    });

    renderCharacteristicsPanel(root, character);

    const filesSection = root.querySelector(".characteristics-panel__files");
    expect(filesSection).not.toBeNull();
    expect(filesSection?.querySelector("h3")?.textContent).toBe("Files");
    const entries = Array.from(
      root.querySelectorAll(".characteristics-panel__files-item"),
    ).map((el) => el.textContent);
    expect(entries).toEqual([
      "Sprite file: kfm.sff",
      "Animation file: kfmanim.air",
      "Sound file: kfm.snd",
      "Command file: kfm.cmd",
      "Constants file: kfm.cns",
      "State file: kfm1.st",
      "State file: kfm2.st",
    ]);
  });

  describe("state files", () => {
    function withReports(reports: StateFileReport[]): HTMLElement {
      const root = document.createElement("div");
      renderCharacteristicsPanel(
        root,
        characterWith({
          constantsFile: "kfm.cns",
          stateFiles: ["a.cns", "b.zss"],
          stateFileReports: reports,
        }),
      );
      return root;
    }

    function items(root: HTMLElement): string[] {
      return Array.from(
        root.querySelectorAll(".characteristics-panel__state-file"),
      ).map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim());
    }

    it("lists each state file the .def names with what became of it", () => {
      const root = withReports([
        { key: "st", path: "cns/a.cns", status: "read", file: "a.cns" },
        { key: "st1", path: "b.zss", status: "read", file: "b.zss" },
        { key: "stcommon", path: "common1.cns", status: "not-in-folder" },
      ]);
      expect(
        root.querySelector(".characteristics-panel__state-files h3")
          ?.textContent,
      ).toBe("State files");
      expect(items(root)).toEqual([
        "st: a.cns, read",
        "st1: b.zss, read",
        "stcommon: common1.cns, not in the folder",
      ]);
    });

    it("says why a file was not read, in its own line, and keeps the others", () => {
      const root = withReports([
        {
          key: "st",
          path: "a.cns",
          status: "error",
          file: "a.cns",
          message: "line 4: bad",
        },
        { key: "st1", path: "b.cns", status: "unreadable", message: "denied" },
        {
          key: "st2",
          path: "c.cns",
          status: "ambiguous",
          candidates: ["x/c.cns", "y/c.cns"],
        },
        { key: "st3", path: "d.cns", status: "read", file: "d.cns" },
      ]);
      expect(items(root)).toEqual([
        "st: a.cns, could not be parsed: line 4: bad",
        "st1: b.cns, could not be read: denied",
        "st2: c.cns, none read, two files share this name: x/c.cns, y/c.cns",
        "st3: d.cns, read",
      ]);
    });

    it("marks a problem apart from a file that is simply not in the folder", () => {
      const root = withReports([
        {
          key: "st",
          path: "a.cns",
          status: "error",
          file: "a.cns",
          message: "bad",
        },
        { key: "stcommon", path: "common1.cns", status: "not-in-folder" },
      ]);
      const problems = root.querySelectorAll(
        ".characteristics-panel__state-file--problem",
      );
      expect(problems).toHaveLength(1);
      expect(problems[0]?.textContent).toContain("a.cns");
    });

    it("replaces the plain state file lines of the Files section", () => {
      const root = withReports([
        { key: "st", path: "a.cns", status: "read", file: "a.cns" },
      ]);
      const labels = Array.from(
        root.querySelectorAll(".characteristics-panel__files-item"),
      ).map((el) => el.textContent);
      expect(labels).toEqual(["Constants file: kfm.cns"]);
    });

    it("shows no State files section when the .def names no state file", () => {
      const root = withReports([]);
      expect(
        root.querySelector(".characteristics-panel__state-files"),
      ).toBeNull();
    });
  });

  it("omits the Files section entirely when no file metadata is present", () => {
    const root = document.createElement("div");
    const character = characterWith({});

    renderCharacteristicsPanel(root, character);

    expect(root.querySelector(".characteristics-panel__files")).toBeNull();
    expect(root.textContent).not.toContain("Files");
    expect(root.textContent).not.toContain("undefined");
  });

  it("shows only the file fields that are present, omitting the rest", () => {
    const root = document.createElement("div");
    const character = characterWith({
      spriteFile: "kfm.sff",
      soundFile: "kfm.snd",
    });

    renderCharacteristicsPanel(root, character);

    const entries = Array.from(
      root.querySelectorAll(".characteristics-panel__files-item"),
    ).map((el) => el.textContent);
    expect(entries).toEqual(["Sprite file: kfm.sff", "Sound file: kfm.snd"]);
  });

  describe("beginner-mode Statedef tooltip (backlog item 022)", () => {
    afterEach(() => {
      resetPreferencesForTests();
    });

    it("keeps the info icon next to the States heading hidden when beginner mode is off", () => {
      const root = document.createElement("div");
      renderCharacteristicsPanel(root, characterWith({}));

      const tooltip = root.querySelector<HTMLElement>(
        ".characteristics-panel__states .info-tooltip",
      );
      expect(tooltip?.hidden).toBe(true);
    });

    it("shows an info icon explaining Statedef next to the States heading when beginner mode is on", () => {
      setBeginnerMode(true);
      const root = document.createElement("div");
      renderCharacteristicsPanel(root, characterWith({}));

      const tooltip = root.querySelector<HTMLElement>(
        ".characteristics-panel__states .info-tooltip",
      );
      expect(tooltip?.hidden).toBe(false);
      expect(tooltip?.textContent).toContain(
        "A named mode of the character's behavior",
      );
    });

    it("reacts to beginner mode being turned on after the panel was already rendered", () => {
      const root = document.createElement("div");
      renderCharacteristicsPanel(root, characterWith({}));

      setBeginnerMode(true);

      expect(
        root.querySelector<HTMLElement>(
          ".characteristics-panel__states .info-tooltip",
        )?.hidden,
      ).toBe(false);
    });

    it("does not leak a stale subscription across repeated renders", () => {
      const root = document.createElement("div");
      renderCharacteristicsPanel(root, characterWith({}));
      renderCharacteristicsPanel(root, characterWith({})); // re-render, as a character switch would

      setBeginnerMode(true);

      const tooltips = root.querySelectorAll(".info-tooltip");
      expect(tooltips).toHaveLength(1);
    });
  });
});
