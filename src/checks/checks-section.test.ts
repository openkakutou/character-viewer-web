import { describe, expect, it, vi } from "vitest";
import type { SectionNavigation } from "../shell/navigation.ts";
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
      "State 210 plays animation 777, which the .air does not define.",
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

  it("renders nothing for a character not loaded", () => {
    const root = document.createElement("div");
    renderChecksSection(root, null, {});
    expect(root.children).toHaveLength(0);
  });
});
