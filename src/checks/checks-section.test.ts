import { describe, expect, it, vi } from "vitest";
import type { SectionNavigation } from "../shell/navigation.ts";
import type { SoundListing } from "../sounds/snd-file.ts";
import type { CharacterData, Frame, StateDef } from "../wasm/types.ts";
import { renderChecksSection } from "./checks-section.ts";
import { REQUIRED_ANIMATIONS } from "./checks.ts";

function frame(group: number, image: number): Frame {
  return {
    group,
    image,
    x: 0,
    y: 0,
    time: 5,
    flip: "",
    blend: "",
    clsn1: [],
    clsn2: [],
  };
}

function state(
  number: number,
  anim: number,
  controllers: StateDef["controllers"] = [],
): StateDef {
  return { number, anim, headerExprs: {}, controllers } as unknown as StateDef;
}

function complete(): CharacterData {
  return {
    animations: REQUIRED_ANIMATIONS.map((number) => ({
      number,
      frames: [frame(0, 0)],
      loopStart: 0,
    })),
    sprites: [
      {
        index: 0,
        sprites: [
          [0, 0],
          [9000, 0],
          [9000, 1],
        ].map(([group, image]) => ({
          group: group as number,
          image: image as number,
          width: 1,
          height: 1,
          axisX: 0,
          axisY: 0,
          palette: 0,
        })),
      },
    ],
    stateDefs: [state(200, 0)],
    stateFileReports: [],
  } as unknown as CharacterData;
}

const everything: SectionNavigation = {
  canOpen: () => true,
  open: vi.fn(),
  onChange: () => () => undefined,
};

describe("renderChecksSection", () => {
  it("says what was looked at when nothing is wrong, and has no list", () => {
    const root = document.createElement("div");
    renderChecksSection(root, complete(), {});
    expect(root.querySelector(".checks__summary")?.textContent).toBe(
      `Nothing missing: ${REQUIRED_ANIMATIONS.length} animations, 3 sprites and 1 state looked at.`,
    );
    expect(root.querySelector(".checks__problems")).toBeNull();
  });

  it("lists each problem as a line, with the thing it names as a link to its section", () => {
    const character = complete();
    character.stateDefs = [
      state(200, 0, [
        { type: "ChangeState", triggers: ["1"], parameters: { value: "3109" } },
      ]),
      state(210, 777),
    ];
    const root = document.createElement("div");
    renderChecksSection(root, character, { navigation: everything });
    expect(root.querySelector(".checks__summary")?.textContent).toBe(
      "2 problems found.",
    );
    const lines = [...root.querySelectorAll(".checks__problems li")].map(
      (li) => li.textContent,
    );
    expect(lines).toContain(
      "Animation 777 is played by state 210, and the .air does not define it.",
    );
    expect(lines).toContain(
      "State 3109 is named by a ChangeState of state 200, and no file defines it.",
    );
    const link = root.querySelector<HTMLAnchorElement>(".checks__problems a");
    expect(link?.getAttribute("href")).toMatch(/^#commands\//);
  });

  it("keeps the sprites no animation uses as a note, apart from the problems", () => {
    const character = complete();
    character.sprites[0]?.sprites.push({
      group: 200,
      image: 3,
      width: 1,
      height: 1,
      axisX: 0,
      axisY: 0,
      palette: 0,
    });
    const root = document.createElement("div");
    renderChecksSection(root, character, { navigation: everything });
    expect(root.querySelector(".checks__summary")?.textContent).toContain(
      "Nothing missing",
    );
    expect(root.querySelector(".checks__notes summary")?.textContent).toBe(
      "1 sprite is used by no animation",
    );
    expect(root.querySelector(".checks__notes a")?.getAttribute("href")).toBe(
      "#sprites/200,3",
    );
  });

  it("names a missing required animation with the states that play it, and writes the name as plain text without a section to open", () => {
    const character = complete();
    character.animations = character.animations.filter(
      (a) => a.number !== 5000,
    );
    character.stateDefs = [state(5000, 5000)];
    const root = document.createElement("div");
    renderChecksSection(root, character, {});
    const line = root.querySelector(".checks__problems li")?.textContent;
    expect(line).toBe(
      "Animation 5000 is not in the .air, and the engine's common states play it. Played by state 5000.",
    );
    expect(root.querySelector(".checks__problems a")).toBeNull();
  });

  it("says a group of missing sprites in one line, as runs, with the animations that name them as links", () => {
    const character = complete();
    character.animations.push(
      {
        number: 8881,
        frames: [0, 1, 2, 3, 5].map((image) => frame(8881, image)),
        loopStart: 0,
      },
      { number: 8884, frames: [frame(8881, 9)], loopStart: 0 },
    );
    const root = document.createElement("div");
    renderChecksSection(root, character, { navigation: everything });
    const lines = [...root.querySelectorAll(".checks__problems li")];
    expect(lines).toHaveLength(1);
    expect(lines[0]?.textContent).toBe(
      "Group 8881: 6 sprites are not in the sprite sheet (images 0 to 3, 5, 9). 2 animations name them: 8881, 8884.",
    );
    expect(
      [...(lines[0]?.querySelectorAll("a") ?? [])].map((a) =>
        a.getAttribute("href"),
      ),
    ).toEqual(["#animation/8881", "#animation/8884"]);
  });

  it("opens the lines of the ChangeState behind a missing state, marked, and of the state that names a missing animation, its anim line marked", () => {
    const character = complete();
    character.stateDefs = [
      state(200, 0, [
        { type: "ChangeState", triggers: ["1"], parameters: { value: "3109" } },
      ]),
      state(210, 777),
    ];
    const showSource = vi.fn();
    const root = document.createElement("div");
    renderChecksSection(root, character, {
      navigation: everything,
      showSource,
    });
    const lines = [...root.querySelectorAll(".checks__problems li")];
    const missingState = lines.find((li) => li.textContent?.includes("3109"));
    missingState?.querySelector<HTMLElement>(".checks__source")?.click();
    expect(showSource).toHaveBeenLastCalledWith([
      { state: 200, mark: { kind: "changeState", target: 3109 } },
    ]);
    const noAnimation = lines.find((li) => li.textContent?.includes("777"));
    noAnimation?.querySelector<HTMLElement>(".checks__source")?.click();
    expect(showSource).toHaveBeenLastCalledWith([
      { state: 210, mark: { kind: "anim" } },
    ]);
  });

  it("has no source button when the page cannot show one", () => {
    const character = complete();
    character.stateDefs = [state(210, 777)];
    const root = document.createElement("div");
    renderChecksSection(root, character, { navigation: everything });
    expect(root.querySelector(".checks__source")).toBeNull();
  });

  it("renders nothing for a character not loaded", () => {
    const root = document.createElement("div");
    renderChecksSection(root, null, {});
    expect(root.children).toHaveLength(0);
  });
});

describe("renderChecksSection: the sounds", () => {
  const play = (value: string) => ({
    type: "PlaySnd",
    triggers: [],
    parameters: { value },
  });
  function withSounds(listing: Promise<SoundListing>) {
    const character = complete();
    character.stateDefs = [
      state(200, 0, [play("5, 0"), play("5, 3")]),
      state(700, 0, [play("0, 0")]),
    ];
    const showSource = vi.fn();
    const root = document.createElement("div");
    renderChecksSection(root, character, {
      navigation: everything,
      showSource,
      soundListing: () => listing,
    });
    return { root, showSource };
  }
  const listed: SoundListing = {
    status: "listed",
    reasons: new Map([["0,0", "missing data chunk"]]),
  };

  it("does not say that nothing is missing while the .snd is being read", () => {
    const { root } = withSounds(new Promise(() => undefined));
    expect(root.querySelector(".checks__summary")?.textContent).toBe(
      "Reading the sounds…",
    );
  });

  it("tells a sound that cannot be decoded and one the .snd lacks, each with its states and the lines to open", async () => {
    const { root, showSource } = withSounds(Promise.resolve(listed));
    await vi.waitFor(() => {
      expect(root.querySelector(".checks__summary")?.textContent).toBe(
        "2 problems found.",
      );
    });
    const lines = [...root.querySelectorAll(".checks__problems li")];
    expect(
      lines.map((li) => li.textContent?.replace(/See the source$/, "")),
    ).toEqual([
      "Group 5: 2 sounds are not in the .snd (samples 0, 3). Played by state 200. ",
      "Sound 0, 0 in the .snd cannot be decoded (missing data chunk). Played by state 700. ",
    ]);
    const hrefs = [...(lines[1]?.querySelectorAll("a") ?? [])].map((a) =>
      a.getAttribute("href"),
    );
    expect(hrefs).toEqual(["#sounds/0,0", "#commands/700"]);
    lines[1]?.querySelector<HTMLElement>(".checks__source")?.click();
    expect(showSource).toHaveBeenLastCalledWith([
      { state: 700, mark: { kind: "sound", group: 0, sample: 0 } },
    ]);
    lines[0]?.querySelector<HTMLElement>(".checks__source")?.click();
    expect(showSource).toHaveBeenLastCalledWith([
      { state: 200, mark: { kind: "sound", group: 5, sample: 0 } },
      { state: 200, mark: { kind: "sound", group: 5, sample: 3 } },
    ]);
  });

  it("says nothing of the sounds when there is no .snd to look in, and then that nothing is missing", async () => {
    const { root } = withSounds(Promise.resolve({ status: "unavailable" }));
    await vi.waitFor(() => {
      expect(root.querySelector(".checks__summary")?.textContent).toContain(
        "Nothing missing",
      );
    });
    expect(root.querySelector(".checks__problems")).toBeNull();
  });
});
