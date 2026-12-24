import { describe, expect, it } from "vitest";
import { readFileAsBytes } from "./character-file-input.ts";
import type { StateFileEntry } from "./def-files-section.ts";
import type { GatheredFile } from "./folder-entries.ts";
import { applyLibraryErrors, gatherStateFiles } from "./state-files.ts";

function gathered(relativePath: string, text = "x"): GatheredFile {
  const name = relativePath.split("/").at(-1) ?? relativePath;
  return { file: new File([text], name), relativePath };
}

const read = readFileAsBytes;

function entry(key: string, path: string): StateFileEntry {
  return { key, path };
}

describe("gatherStateFiles", () => {
  it("supplies the bytes of each named file under the entry as written, finding it by its name in the folder", async () => {
    const result = await gatherStateFiles(
      [entry("st", "cns/Main.cns"), entry("st1", "Extra.zss")],
      [
        gathered("ryu/states/main.CNS", "main"),
        gathered("ryu/Extra.zss", "extra"),
      ],
      read,
    );
    expect(Object.keys(result.stateFiles)).toEqual([
      "cns/Main.cns",
      "Extra.zss",
    ]);
    expect(new TextDecoder().decode(result.stateFiles["cns/Main.cns"])).toBe(
      "main",
    );
    expect(result.reports).toEqual([
      { key: "st", path: "cns/Main.cns", status: "read", file: "main.CNS" },
      { key: "st1", path: "Extra.zss", status: "read", file: "Extra.zss" },
    ]);
  });

  it("says a file is not in the folder, and supplies nothing for it", async () => {
    const result = await gatherStateFiles(
      [entry("stcommon", "common1.cns")],
      [gathered("ryu/ryu.cns")],
      read,
    );
    expect(result.stateFiles).toEqual({});
    expect(result.reports).toEqual([
      { key: "stcommon", path: "common1.cns", status: "not-in-folder" },
    ]);
  });

  it("takes the script sibling of a missing file, as Ikemen GO does, under the key the library expects", async () => {
    const result = await gatherStateFiles(
      [entry("stcommon", "common1.cns")],
      [gathered("ryu/common1.cns.zss", "zss")],
      read,
    );
    expect(Object.keys(result.stateFiles)).toEqual(["common1.cns.zss"]);
    expect(result.reports).toEqual([
      {
        key: "stcommon",
        path: "common1.cns",
        status: "read",
        file: "common1.cns.zss",
      },
    ]);
  });

  it("does not look for a sibling of a script", async () => {
    const result = await gatherStateFiles(
      [entry("st", "a.zss")],
      [gathered("ryu/a.zss.zss")],
      read,
    );
    expect(result.reports[0]?.status).toBe("not-in-folder");
  });

  it("reports a name two files share, reads neither, and goes on with the others", async () => {
    const result = await gatherStateFiles(
      [entry("st", "a.cns"), entry("st1", "b.cns")],
      [gathered("x/a.cns"), gathered("y/a.cns"), gathered("x/b.cns")],
      read,
    );
    expect(Object.keys(result.stateFiles)).toEqual(["b.cns"]);
    expect(result.reports[0]).toEqual({
      key: "st",
      path: "a.cns",
      status: "ambiguous",
      candidates: ["x/a.cns", "y/a.cns"],
    });
    expect(result.reports[1]?.status).toBe("read");
  });

  it("reports a file that cannot be read with the reason, and goes on with the others", async () => {
    const failing = async (file: File): Promise<Uint8Array> => {
      if (file.name === "a.cns") throw new Error("denied");
      return read(file);
    };
    const result = await gatherStateFiles(
      [entry("st", "a.cns"), entry("st1", "b.cns")],
      [gathered("a.cns"), gathered("b.cns")],
      failing,
    );
    expect(result.reports[0]).toEqual({
      key: "st",
      path: "a.cns",
      status: "unreadable",
      message: "denied",
    });
    expect(Object.keys(result.stateFiles)).toEqual(["b.cns"]);
  });

  it("reads a file named twice once", async () => {
    let reads = 0;
    const counting = async (file: File): Promise<Uint8Array> => {
      reads += 1;
      return read(file);
    };
    const result = await gatherStateFiles(
      [entry("st", "a.cns"), entry("st1", "a.cns")],
      [gathered("a.cns")],
      counting,
    );
    expect(reads).toBe(1);
    expect(result.reports.map((r) => r.status)).toEqual(["read", "read"]);
  });

  it("reads a Shift-JIS state file as UTF-8", async () => {
    const sjis = new File([new Uint8Array([0x94, 0x67, 0x93, 0xae])], "a.cns");
    const result = await gatherStateFiles(
      [entry("st", "a.cns")],
      [{ file: sjis, relativePath: "a.cns" }],
      read,
    );
    expect(new TextDecoder().decode(result.stateFiles["a.cns"])).toBe("波動");
  });
});

describe("applyLibraryErrors", () => {
  it("marks a file the library could not parse, with its message, and leaves the others", () => {
    const reports = applyLibraryErrors(
      [
        {
          key: "st",
          path: "cns/a.cns",
          status: "read" as const,
          file: "a.cns",
        },
        { key: "st1", path: "b.zss", status: "read" as const, file: "b.zss" },
        { key: "st2", path: "c.cns", status: "not-in-folder" as const },
      ],
      {
        stateErrors: [{ file: "CNS\\A.cns", error: "line 4: bad header" }],
        scripts: [{ file: "b.zss", error: "unterminated block" }],
      },
    );
    expect(reports.map((r) => r.status)).toEqual([
      "error",
      "error",
      "not-in-folder",
    ]);
    expect(reports[0]?.message).toBe("line 4: bad header");
    expect(reports[1]?.message).toBe("unterminated block");
  });

  it("ignores what the library says of a file that was never supplied", () => {
    const reports = applyLibraryErrors(
      [
        {
          key: "stcommon",
          path: "common1.cns",
          status: "not-in-folder" as const,
        },
      ],
      {
        stateErrors: [{ file: "common1.cns", error: "not found" }],
        scripts: [],
      },
    );
    expect(reports[0]?.status).toBe("not-in-folder");
  });

  it("keeps the reports as they were when the library reports no error", () => {
    const input = [
      { key: "st", path: "a.cns", status: "read" as const, file: "a.cns" },
    ];
    expect(applyLibraryErrors(input, { stateErrors: [], scripts: [] })).toEqual(
      input,
    );
  });
});
