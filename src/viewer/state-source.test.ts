import { describe, expect, it, vi } from "vitest";
import type { GatheredFile } from "../input/folder-entries.ts";
import type { StateSpan } from "../wasm/bridge.ts";
import type { ActionSpan } from "../wasm/bridge.ts";
import type { CharacterData } from "../wasm/types.ts";
import { createStateSourceReader, markedLineOf } from "./state-source.ts";

const CNS = [
  "; the constants", // 1
  "[Data]", // 2
  "life = 1000", // 3
  "", // 4
  "[Statedef 200]", // 5
  "type = S", // 6
  "", // 7
  "[State 200, hit]", // 8
  "type = HitDef", // 9
  "", // 10
  "[Statedef 210]", // 11
  "type = S", // 12
].join("\n");

const SPANS: StateSpan[] = [
  {
    kind: "preamble",
    number: 0,
    index: 0,
    headerLine: 0,
    startLine: 1,
    endLine: 4,
  },
  {
    kind: "state",
    number: 200,
    index: 0,
    headerLine: 5,
    startLine: 5,
    endLine: 9,
  },
  {
    kind: "state",
    number: 210,
    index: 1,
    headerLine: 11,
    startLine: 10,
    endLine: 12,
  },
];

function gathered(path: string, text: string | Uint8Array): GatheredFile {
  const name = path.split("/").at(-1) ?? path;
  const bytes =
    typeof text === "string" ? new TextEncoder().encode(text) : text;
  return { file: new File([bytes as BlobPart], name), relativePath: path };
}

function character(extra: Partial<CharacterData> = {}): CharacterData {
  return {
    constantsFile: "hero.cns",
    commandFile: "",
    stateFiles: [],
    stateDefs: [],
    ...extra,
  } as CharacterData;
}

const FIRST_HIT = { kind: "attack", type: "HitDef", index: 0 } as const;

describe("createStateSourceReader", () => {
  it("gives the lines of a .cns state as written, with the file and the line numbers of the file", async () => {
    const spansOf = vi.fn(async () => ({ ok: true as const, spans: SPANS }));
    const reader = createStateSourceReader({
      character: character(),
      files: [gathered("hero/hero.cns", CNS)],
      spansOf,
    });
    const [source] = await reader.read(200);
    expect(source).toEqual({
      file: "hero.cns",
      kind: "cns",
      firstLine: 5,
      lastLine: 9,
      text: "[Statedef 200]\ntype = S\n\n[State 200, hit]\ntype = HitDef",
      markedLine: null,
    });
  });

  it("reads the file once for every state asked", async () => {
    const spansOf = vi.fn(async () => ({ ok: true as const, spans: SPANS }));
    const reader = createStateSourceReader({
      character: character(),
      files: [gathered("hero/hero.cns", CNS)],
      spansOf,
    });
    await reader.read(200);
    await reader.read(210);
    expect(spansOf).toHaveBeenCalledTimes(1);
  });

  it("finds a state in the .cmd and in the state files the .def names, not in a file that lacks it", async () => {
    const spansOf = vi.fn(async (bytes: Uint8Array) => ({
      ok: true as const,
      spans: new TextDecoder().decode(bytes).includes("Statedef -1")
        ? [
            {
              kind: "state" as const,
              number: -1,
              index: 0,
              headerLine: 1,
              startLine: 1,
              endLine: 2,
            },
          ]
        : [],
    }));
    const reader = createStateSourceReader({
      character: character({
        commandFile: "hero.cmd",
        stateFiles: ["States/sys.st"],
      }),
      files: [
        gathered("hero/hero.cns", CNS),
        gathered("hero/hero.cmd", "[Statedef -1]\ntype = S"),
        gathered("hero/States/sys.st", "[Statedef -1]\nvalue = 1"),
      ],
      spansOf,
    });
    const sources = await reader.read(-1);
    expect(sources.map((source) => source.file).sort()).toEqual([
      "hero.cmd",
      "sys.st",
    ]);
  });

  it("reads a Shift-JIS file as text", async () => {
    // "[Statedef 5]\n名" in Shift-JIS: the name is 0x96 0xBC.
    const bytes = new Uint8Array([
      ...new TextEncoder().encode("[Statedef 5]\n"),
      0x96,
      0xbc,
    ]);
    const reader = createStateSourceReader({
      character: character(),
      files: [gathered("hero/hero.cns", bytes)],
      spansOf: async () => ({
        ok: true as const,
        spans: [
          {
            kind: "state" as const,
            number: 5,
            index: 0,
            headerLine: 1,
            startLine: 1,
            endLine: 2,
          },
        ],
      }),
    });
    const [source] = await reader.read(5);
    expect(source?.text).toBe("[Statedef 5]\n名");
  });

  it("finds the block of a .zss state in its file, with its first line", async () => {
    const zssFile =
      "# helpers\n\nStatedef 3000 {\n  changeState{value: 0}\n}\n";
    const body = "Statedef 3000 {\n  changeState{value: 0}\n}";
    const reader = createStateSourceReader({
      character: character({
        stateFiles: ["hero.zss"],
        states: [
          {
            number: 3000,
            parts: [
              {
                file: "hero.zss",
                zss: { kind: "Statedef", number: 3000, headerParams: {}, body },
              },
            ],
          },
        ],
      }),
      files: [
        gathered("hero/hero.cns", CNS),
        gathered("hero/hero.zss", zssFile),
      ],
      spansOf: async () => ({ ok: true as const, spans: [] }),
    });
    const sources = await reader.read(3000);
    expect(sources).toEqual([
      {
        file: "hero.zss",
        kind: "zss",
        firstLine: 3,
        lastLine: 5,
        text: body,
        markedLine: null,
      },
    ]);
  });

  it("waits for the states to be read before it cuts a .zss block, whose text the library gives only then", async () => {
    const zssFile = "Statedef 3000 {\n  changeState{value: 0}\n}\n";
    const body = "Statedef 3000 {\n  changeState{value: 0}\n}";
    const data = character({
      stateFiles: ["hero.zss"],
      states: [
        {
          number: 3000,
          parts: [
            {
              file: "hero.zss",
              zss: {
                kind: "Statedef",
                number: 3000,
                headerParams: {},
                body: "",
              },
            },
          ],
        },
      ],
    });
    const readStates = vi.fn(async () => {
      const part = data.states?.[0]?.parts[0];
      if (part?.zss !== undefined) part.zss.body = body;
    });
    const reader = createStateSourceReader({
      character: data,
      files: [gathered("hero/hero.zss", zssFile)],
      spansOf: async () => ({ ok: true as const, spans: [] }),
      readStates,
    });
    const [source] = await reader.read(3000);
    expect(readStates).toHaveBeenCalledTimes(1);
    expect(source?.text).toBe(body);
    expect(source?.firstLine).toBe(1);
  });

  it("says nothing of a state no file the viewer can read defines, and of a file the folder lacks", async () => {
    const reader = createStateSourceReader({
      character: character({ constantsFile: "missing.cns" }),
      files: [],
      spansOf: async () => ({ ok: true as const, spans: [] }),
    });
    expect(await reader.read(200)).toEqual([]);
  });

  it("passes over a file the library cannot count the lines of", async () => {
    const reader = createStateSourceReader({
      character: character(),
      files: [gathered("hero/hero.cns", CNS)],
      spansOf: async () => ({ ok: false as const, error: "cns: bad" }),
    });
    expect(await reader.read(200)).toEqual([]);
  });
});

describe("the line a mark points at", () => {
  const block = [
    "[Statedef 192]", // 1
    "type = S",
    "anim = 191", // 3
    "",
    "[State 191, 1]", // 5
    "type = ChangeAnim",
    "value = 3109", // 7: not a ChangeState
    "",
    "[State 191, 2]", // 9
    "type = ChangeState",
    "trigger1 = time = 30",
    "value = 3109", // 12
  ];

  it("is the anim line of the state's header, in the file's numbers", () => {
    expect(markedLineOf(block, 9621, "cns", { kind: "anim" })).toBe(9623);
  });

  it("is the value line of the ChangeState that names the target, not of another controller that has the same number", () => {
    expect(
      markedLineOf(block, 100, "cns", { kind: "changeState", target: 3109 }),
    ).toBe(111);
  });

  it("is nothing when the block has no such line", () => {
    expect(
      markedLineOf(block, 1, "cns", { kind: "changeState", target: 999 }),
    ).toBeNull();
    expect(
      markedLineOf(["[Statedef 1]"], 1, "cns", { kind: "anim" }),
    ).toBeNull();
  });

  it("finds them in a .zss block too, by the line that says it", () => {
    const zss = [
      "StateDef 192 {",
      "  anim = 191;",
      "  ChangeState{ value = 3109 }",
      "}",
    ];
    expect(markedLineOf(zss, 10, "zss", { kind: "anim" })).toBe(11);
    expect(
      markedLineOf(zss, 10, "zss", { kind: "changeState", target: 3109 }),
    ).toBe(12);
  });

  it("is given with the lines of a state the reader reads", async () => {
    const reader = createStateSourceReader({
      character: character(),
      files: [gathered("hero/hero.cns", `${CNS}\nanim = 7`)],
      spansOf: async () => ({ ok: true, spans: SPANS }),
    });
    const [source] = await reader.read(200, { kind: "anim" });
    expect(source?.markedLine).toBeNull();
  });
});

describe("createStateSourceReader: an animation", () => {
  const AIR = [
    "; hero", // 1
    "[Begin Action 0]", // 2
    "0,0, 0,0, 5", // 3
    "0,1, 0,0, 5", // 4
    "",
    "[Begin Action 5]", // 6
    "0,2, 0,0, 5", // 7
  ].join("\n");
  const spans: ActionSpan[] = [
    {
      number: 0,
      index: 0,
      headerLine: 2,
      startLine: 1,
      endLine: 5,
      defaults: [],
      frames: [
        { index: 0, line: 3, startLine: 3, clsn: [] },
        { index: 1, line: 4, startLine: 4, clsn: [] },
      ],
    },
    {
      number: 5,
      index: 1,
      headerLine: 6,
      startLine: 6,
      endLine: 7,
      defaults: [],
      frames: [{ index: 0, line: 7, startLine: 7, clsn: [] }],
    },
  ];
  const make = (animationFile = "hero.air") =>
    createStateSourceReader({
      character: character({ animationFile }),
      files: [gathered("hero/hero.air", AIR)],
      actionSpansOf: async () => ({ ok: true, spans }),
    });

  it("gives the lines of an action as written and the line of the frame it is asked for", async () => {
    const [source] = await make().readAnimation(0, 1);
    expect(source).toEqual({
      file: "hero.air",
      kind: "cns",
      firstLine: 1,
      lastLine: 5,
      text: "; hero\n[Begin Action 0]\n0,0, 0,0, 5\n0,1, 0,0, 5\n",
      markedLine: 4,
    });
  });

  it("marks nothing when no frame is asked for, or the frame is not in the action's own text", async () => {
    expect((await make().readAnimation(5))[0]?.markedLine).toBeNull();
    expect((await make().readAnimation(5, 3))[0]?.markedLine).toBeNull();
  });

  it("says nothing of an action the file lacks, or when the character has no .air to read", async () => {
    expect(await make().readAnimation(99)).toEqual([]);
    expect(await make("").readAnimation(0)).toEqual([]);
    expect(await make("missing.air").readAnimation(0)).toEqual([]);
  });
});

describe("the line a sound mark points at", () => {
  const block = [
    "[Statedef 700]", // 1
    "type = S",
    "",
    "[State 700, 1]", // 4
    "type = PlaySnd",
    "value = 5, 0", // 6: another sound
    "",
    "[State 700, 2]", // 8
    "type = PlaySnd",
    "value = s0,0", // 10
    "",
    "[State 700, 3]", // 12
    "type = HitDef",
    "hitsound = S3, 10", // 14
  ];

  it("is the PlaySnd value line that names the sound, with or without the S prefix", () => {
    expect(
      markedLineOf(block, 1, "cns", { kind: "sound", group: 0, sample: 0 }),
    ).toBe(10);
    expect(
      markedLineOf(block, 1, "cns", { kind: "sound", group: 5, sample: 0 }),
    ).toBe(6);
  });

  it("is the hitsound line of a HitDef, and does not take 10 for 1", () => {
    expect(
      markedLineOf(block, 1, "cns", { kind: "sound", group: 3, sample: 10 }),
    ).toBe(14);
    expect(
      markedLineOf(block, 1, "cns", { kind: "sound", group: 3, sample: 1 }),
    ).toBeNull();
  });

  it("is found in a .zss block by the parameter that names it", () => {
    const zss = [
      "StateDef 700 {",
      "  playSnd{value: s7000,46}",
      "  hitDef{ hitsound: s3,10; guardsound: 3,11 }",
      "}",
    ];
    expect(
      markedLineOf(zss, 20, "zss", { kind: "sound", group: 7000, sample: 46 }),
    ).toBe(21);
    expect(
      markedLineOf(zss, 20, "zss", { kind: "sound", group: 3, sample: 10 }),
    ).toBe(22);
  });
});

describe("the line a HitDef mark points at", () => {
  const block = [
    "[Statedef 3100]", // 1
    "type = S",
    "",
    "[State 3100, Spark]", // 4
    "type = Explod",
    "damage = 99", // 6: not a HitDef
    "",
    "[State 3100, Hit]", // 8
    "type = HitDef",
    "attr = S, SA",
    "damage = ifelse(var(1) > 0, 150, 120), 10", // 11
    "",
    "[State 3100, Second hit]", // 13
    "type = HitDef",
    "damage = 30", // 15
  ];

  it("is the damage line of the first HitDef, not of another controller", () => {
    expect(markedLineOf(block, 1, "cns", FIRST_HIT)).toBe(11);
  });

  it("is the line of the attack of the type and place asked for", () => {
    const second = { ...FIRST_HIT, index: 1 };
    expect(markedLineOf(block, 1, "cns", second)).toBe(15);
    expect(
      markedLineOf(block, 1, "cns", { ...FIRST_HIT, index: 2 }),
    ).toBeNull();
    const life = {
      kind: "attack",
      type: "TargetLifeAdd",
      index: 0,
    } as const;
    expect(
      markedLineOf(
        [
          "[State 810, a]",
          "value = 3",
          "[State 810, b]",
          "value = -80",
          "type = TargetLifeAdd",
        ],
        1,
        "cns",
        life,
      ),
    ).toBe(4);
  });

  it("is the type line of a HitDef that sets no damage", () => {
    expect(
      markedLineOf(
        ["[State 1, Hit]", "type = HitDef", "attr = S, NA"],
        20,
        "cns",
        FIRST_HIT,
      ),
    ).toBe(21);
  });

  it("is nothing when the block has no HitDef, and is found in a .zss block", () => {
    expect(
      markedLineOf(["[Statedef 1]", "type = S"], 1, "cns", FIRST_HIT),
    ).toBeNull();
    const zss = [
      "StateDef 3100 {",
      "  hitDef{",
      "    attr: S, SA;",
      "    damage: 120, 10;",
      "  }",
      "}",
    ];
    expect(markedLineOf(zss, 40, "zss", FIRST_HIT)).toBe(43);
  });
});
