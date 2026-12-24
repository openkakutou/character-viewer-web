import { describe, expect, it, vi } from "vitest";
import type { GatheredFile } from "../input/folder-entries.ts";
import type { StateSpan } from "../wasm/bridge.ts";
import type { CharacterData } from "../wasm/types.ts";
import { createStateSourceReader } from "./state-source.ts";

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
      { file: "hero.zss", kind: "zss", firstLine: 3, lastLine: 5, text: body },
    ]);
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
