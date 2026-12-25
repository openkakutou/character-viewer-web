import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  loadControllers,
  resetWasmBridgeForTests,
  resolveSpritePixels,
} from "../wasm/bridge.ts";
import type { WasmBridgeOptions } from "../wasm/bridge.ts";
import {
  type CharacterFileInputOptions,
  loadCharacterFromChosenDef,
  loadCharacterFromFolderFiles,
  readFileAsBytes,
  resolveDefCandidates,
  resolveReferencedFile,
} from "./character-file-input.ts";
import type { GatheredFile } from "./folder-entries.ts";

// Real WASM assets (public/wasm/, gitignored) fetched via `npm run
// wasm:download` before tests run — injected as Node-backed stubs since
// there is no running dev server under jsdom. Mirrors
// src/wasm/bridge.test.ts's own setup.
const publicWasmDir = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "public",
  "wasm",
);
const testOptions: WasmBridgeOptions = {
  fetchWasmExecSource: async () =>
    readFileSync(path.join(publicWasmDir, "wasm_exec.js"), "utf-8"),
  fetchWasmBytes: async () =>
    new Uint8Array(readFileSync(path.join(publicWasmDir, "character.wasm"))),
};

const testdataDir = path.resolve(import.meta.dirname, "..", "wasm", "testdata");
function fixtureBytes(name: string): Uint8Array {
  return new Uint8Array(readFileSync(path.join(testdataDir, name)));
}

function textBytes(text: string): Uint8Array {
  return new Uint8Array(new TextEncoder().encode(text));
}

function fileFromBytes(name: string, bytes: Uint8Array): File {
  return new File([bytes as BufferSource], name);
}

function gathered(
  relativePath: string,
  bytes: Uint8Array | string,
): GatheredFile {
  const name = relativePath.split("/").at(-1) ?? relativePath;
  const fileBytes = typeof bytes === "string" ? textBytes(bytes) : bytes;
  return { file: fileFromBytes(name, fileBytes), relativePath };
}

beforeEach(() => {
  resetWasmBridgeForTests();
});

describe("resolveDefCandidates", () => {
  it("returns no-files for an empty folder", () => {
    expect(resolveDefCandidates([])).toEqual({ status: "no-files" });
  });

  it("returns no-candidate when nothing in the folder ends with .def", () => {
    const files = [gathered("readme.txt", "notes"), gathered("ryu.sff", "sff")];
    expect(resolveDefCandidates(files)).toEqual({ status: "no-candidate" });
  });

  it("auto-selects the single .def file found, case-insensitively", () => {
    const def = gathered("chars/ryu/Ryu.DEF", "[Files]\n");
    const files = [gathered("chars/ryu/ryu.sff", "sff"), def];

    expect(resolveDefCandidates(files)).toEqual({
      status: "success",
      entry: def,
    });
  });

  it("asks for a choice when more than one .def file is found", () => {
    const defA = gathered("ryu/ryu.def", "a");
    const defB = gathered("ken/ken.def", "b");

    const result = resolveDefCandidates([defA, defB]);

    expect(result).toEqual({
      status: "needs-selection",
      candidates: [defA, defB],
    });
  });
});

describe("resolveReferencedFile", () => {
  it("reports no-reference for a blank/whitespace-only referenced path", () => {
    expect(resolveReferencedFile("  ", [])).toEqual({ status: "no-reference" });
  });

  it("resolves an exact-case basename match, ignoring the reference's own subfolder", () => {
    const sff = gathered("sprites/kfm.sff", "sff-bytes");
    const result = resolveReferencedFile("kfm.sff", [sff]);
    expect(result).toEqual({ status: "success", entry: sff });
  });

  it("falls back to a case-insensitive basename match when no exact-case match exists", () => {
    const sff = gathered("sprites/KFM.SFF", "sff-bytes");
    const result = resolveReferencedFile("kfm.sff", [sff]);
    expect(result).toEqual({ status: "success", entry: sff });
  });

  it("reports not-found, naming the referenced filename, when nothing in the folder matches", () => {
    const result = resolveReferencedFile("kfm.sff", [
      gathered("other.sff", "x"),
    ]);
    expect(result).toEqual({ status: "not-found", referencedName: "kfm.sff" });
  });

  it("tells two files of one name apart by the folders the reference names, as the engine reads the path from the .def", () => {
    const top = gathered("link/Young_Link.cns", "1");
    const inner = gathered("link/Young_Link_unotag/Young_Link.cns", "2");
    expect(
      resolveReferencedFile("Young_Link_unotag\\Young_Link.cns", [top, inner]),
    ).toEqual({ status: "success", entry: inner });
    expect(
      resolveReferencedFile("young_link_unotag/young_link.cns", [top, inner]),
    ).toEqual({ status: "success", entry: inner });
  });

  it("keeps a reference with folders ambiguous when its folders do not tell the files apart", () => {
    const a = gathered("link/x/kfm.sff", "1");
    const b = gathered("link/y/kfm.sff", "2");
    expect(resolveReferencedFile("z/kfm.sff", [a, b])).toMatchObject({
      status: "ambiguous",
    });
  });

  it("reports ambiguous, listing every candidate, when more than one file shares the exact basename", () => {
    const a = gathered("a/kfm.sff", "1");
    const b = gathered("b/kfm.sff", "2");
    const result = resolveReferencedFile("kfm.sff", [a, b]);
    expect(result).toEqual({
      status: "ambiguous",
      referencedName: "kfm.sff",
      candidates: [a, b],
    });
  });
});

describe("loadCharacterFromChosenDef / loadCharacterFromFolderFiles", () => {
  function defText(): string {
    return "[Info]\nname = File Input Test Character\n\n[Files]\nsprite = ryu.sff\nanim = ryu.air\ncns = ryu.cns\n";
  }

  function completeFolder(): GatheredFile[] {
    return [
      gathered("ryu/ryu.def", defText()),
      gathered("ryu/ryu.air", fixtureBytes("sample.air")),
      gathered("ryu/ryu.sff", fixtureBytes("v1-basic.sff")),
      gathered("ryu/ryu.cns", fixtureBytes("sample.cns")),
    ];
  }

  it("loads the character when exactly one .def is found and every required reference resolves", async () => {
    const result = await loadCharacterFromFolderFiles(
      completeFolder(),
      testOptions,
    );

    expect(result.status).toBe("success");
    if (result.status !== "success") throw new Error("expected success");
    expect(result.character.name).toBe("File Input Test Character");
    expect(result.character.animations).toHaveLength(2);
  });

  it("loads the command file the .def names and gives its commands with the character", async () => {
    const files = [
      ...completeFolder().slice(1),
      gathered("ryu/ryu.def", `${defText()}cmd = ryu.cmd\n`),
      gathered("ryu/ryu.cmd", fixtureBytes("sample.cmd")),
    ];
    const result = await loadCharacterFromFolderFiles(files, testOptions);

    expect(result.status).toBe("success");
    if (result.status !== "success") throw new Error("expected success");
    expect(result.character.commands.commands.map((c) => c.name)).toEqual([
      "a",
      "QCF_a",
    ]);
    expect(result.character.commands.commands[1]?.input).toBe("~D, DF, F, a");
  });

  it("loads a character with no cmd line in its .def, with no commands and no error", async () => {
    const result = await loadCharacterFromFolderFiles(
      completeFolder(),
      testOptions,
    );
    expect(result.status).toBe("success");
    if (result.status !== "success") throw new Error("expected success");
    expect(result.character.commands.commands).toEqual([]);
    expect(result.character.commandError).toBeUndefined();
  });

  it("still loads the character when the .cmd the .def names is not in the folder", async () => {
    const files = [
      gathered("ryu/ryu.def", `${defText()}cmd = missing.cmd\n`),
      ...completeFolder().slice(1),
    ];
    const result = await loadCharacterFromFolderFiles(files, testOptions);
    expect(result.status).toBe("success");
    if (result.status !== "success") throw new Error("expected success");
    expect(result.character.commandFile).toBe("missing.cmd");
    expect(result.character.commands.commands).toEqual([]);
  });

  it("reads the command names of a Shift-JIS .cmd as the text they are, not as replacement characters", async () => {
    // "name = 波動拳" in Shift-JIS, as old Japanese characters write it.
    const sjis = new Uint8Array([
      ...textBytes('[Command]\nname = "'),
      0x94,
      0x67,
      0x93,
      0xae,
      0x8c,
      0x9d,
      ...textBytes('"\ncommand = ~D, DF, F, x\n'),
    ]);
    const files = [
      gathered("ryu/ryu.def", `${defText()}cmd = ryu.cmd\n`),
      ...completeFolder().slice(1),
      gathered("ryu/ryu.cmd", sjis),
    ];
    const result = await loadCharacterFromFolderFiles(files, testOptions);
    expect(result.status).toBe("success");
    if (result.status !== "success") throw new Error("expected success");
    expect(result.character.commands.commands[0]?.name).toBe("波動拳");
  });

  it("reads the state files the .def names, .cns and .zss alike, and gives their states with the character's", async () => {
    const files = [
      gathered(
        "ryu/ryu.def",
        `${defText()}st = ryu.cns\nst1 = extra.cns\nst2 = script.zss\n`,
      ),
      ...completeFolder().slice(1),
      gathered("ryu/extra.cns", "[Statedef 1000]\ntype = S\nanim = 1000\n"),
      gathered(
        "ryu/script.zss",
        "[Statedef 1100; type: S; movetype: A; anim: 1100;]\nchangeAnim{value: 1105}\n",
      ),
    ];
    const result = await loadCharacterFromFolderFiles(files, testOptions);

    expect(result.status).toBe("success");
    if (result.status !== "success") throw new Error("expected success");
    await loadControllers(result.character, testOptions);
    const byNumber = Object.fromEntries(
      result.character.stateDefs.map((s) => [s.number, s]),
    );
    expect(byNumber[1000]?.anim).toBe(1000);
    expect(byNumber[1100]).toMatchObject({ anim: 1100, moveType: "A" });
    expect(byNumber[1100]?.controllers[0]).toMatchObject({
      type: "ChangeAnim",
      parameters: { value: "1105" },
    });
    // The states of the cns entry are still there.
    expect(byNumber[0]).toBeDefined();
    expect(
      result.character.stateFileReports?.map((r) => [r.key, r.status]),
    ).toEqual([
      ["st", "read"],
      ["st1", "read"],
      ["st2", "read"],
    ]);
  });

  it("says a state file the folder lacks is not in the folder, without failing the load or hiding the others", async () => {
    const files = [
      gathered(
        "ryu/ryu.def",
        `${defText()}st1 = extra.cns\nstcommon = common1.cns\n`,
      ),
      ...completeFolder().slice(1),
      gathered("ryu/extra.cns", "[Statedef 1000]\nanim = 1000\n"),
    ];
    const result = await loadCharacterFromFolderFiles(files, testOptions);

    expect(result.status).toBe("success");
    if (result.status !== "success") throw new Error("expected success");
    expect(result.character.stateDefs.some((s) => s.number === 1000)).toBe(
      true,
    );
    expect(result.character.stateFileReports).toEqual([
      { key: "st1", path: "extra.cns", status: "read", file: "extra.cns" },
      { key: "stcommon", path: "common1.cns", status: "not-in-folder" },
    ]);
  });

  it("tells which palette file the character is drawn with by default, and none when the .def names none", async () => {
    const files = [
      ...completeFolder().slice(1),
      gathered(
        "ryu/ryu.def",
        `${defText()}pal3 = c.act\npal1 = a.act\n[Info]\npal.defaults = 3\n`,
      ),
    ];
    const withPalettes = await loadCharacterFromFolderFiles(files, testOptions);
    expect(withPalettes.status).toBe("success");
    if (withPalettes.status !== "success") throw new Error("expected success");
    expect(withPalettes.character.defaultPalette).toBe("a.act");

    const without = await loadCharacterFromFolderFiles(
      completeFolder(),
      testOptions,
    );
    if (without.status !== "success") throw new Error("expected success");
    expect(without.character.defaultPalette).toBeNull();
  });

  describe("a 3D character", () => {
    const mannequinDir = path.resolve(
      import.meta.dirname,
      "..",
      "model3d",
      "testdata",
      "mannequin",
    );

    function mannequinFolder(skip: string[] = []): GatheredFile[] {
      return [
        "mannequin.def",
        "mannequin.air",
        "mannequin.cns",
        "mannequin.cmd",
        "mannequin.glb",
      ]
        .filter((name) => !skip.includes(name))
        .map((name) =>
          gathered(
            `mannequin/${name}`,
            new Uint8Array(readFileSync(path.join(mannequinDir, name))),
          ),
        );
    }

    it("loads without a sprite sheet, with its poses and its model read", async () => {
      const result = await loadCharacterFromFolderFiles(
        mannequinFolder(),
        testOptions,
      );
      expect(result.status).toBe("success");
      if (result.status !== "success") throw new Error("expected success");
      expect(result.character.model).toBe("mannequin.glb");
      expect(result.character.animations[0]?.frames[0]?.pose).toEqual({
        clip: "Fight_Idle_Loop",
        tick: 0,
      });
      expect(result.character.model3d?.info.clips.length).toBeGreaterThan(20);
      expect(result.character.model3d?.info.variants).toEqual(["pal1", "pal2"]);
      expect(result.character.model3dError).toBeUndefined();
    });

    it("says why the model cannot be shown when the file is not in the folder, and still loads", async () => {
      const result = await loadCharacterFromFolderFiles(
        mannequinFolder(["mannequin.glb"]),
        testOptions,
      );
      expect(result.status).toBe("success");
      if (result.status !== "success") throw new Error("expected success");
      expect(result.character.model3d).toBeUndefined();
      expect(result.character.model3dError).toBe(
        "The model mannequin.glb is not in the folder.",
      );
    });

    it("says why when the model is not a glb", async () => {
      const files = [
        ...mannequinFolder(["mannequin.glb"]),
        gathered(
          "mannequin/mannequin.glb",
          "not a glb at all, but long enough",
        ),
      ];
      const result = await loadCharacterFromFolderFiles(files, testOptions);
      if (result.status !== "success") throw new Error("expected success");
      expect(result.character.model3dError).toBe(
        "The model mannequin.glb could not be read: not a glb file",
      );
    });
  });

  it("reports no state file for a .def that names none", async () => {
    const result = await loadCharacterFromFolderFiles(
      completeFolder(),
      testOptions,
    );
    expect(result.status).toBe("success");
    if (result.status !== "success") throw new Error("expected success");
    expect(result.character.stateFileReports).toEqual([]);
  });

  it("also returns the sheet on success, open for its sprites to be decoded on demand", async () => {
    const result = await loadCharacterFromFolderFiles(
      completeFolder(),
      testOptions,
    );

    expect(result.status).toBe("success");
    if (result.status !== "success") throw new Error("expected success");
    const [sprite] = await resolveSpritePixels(result.sheet, [[0, 0]], null);
    expect(sprite?.ok).toBe(true);
  });

  it("resolves a referenced file that sits in a different subfolder than the .def itself", async () => {
    const files = [
      gathered("pack/ryu.def", defText()),
      gathered("pack/sprites/ryu.sff", fixtureBytes("v1-basic.sff")),
      gathered("pack/anims/ryu.air", fixtureBytes("sample.air")),
      gathered("pack/logic/ryu.cns", fixtureBytes("sample.cns")),
    ];

    const result = await loadCharacterFromFolderFiles(files, testOptions);

    expect(result.status).toBe("success");
  });

  it("prompts for a choice, without reading anything, when the folder has two .def files", async () => {
    const defA = gathered("ryu/ryu.def", defText());
    const defB = gathered("ken/ken.def", defText());

    const result = await loadCharacterFromFolderFiles(
      [defA, defB],
      testOptions,
    );

    expect(result).toEqual({
      status: "needs-selection",
      candidates: [defA, defB],
    });
  });

  it("reports no-candidate when the folder has no .def file at all", async () => {
    const result = await loadCharacterFromFolderFiles(
      [gathered("ryu.sff", "x")],
      testOptions,
    );
    expect(result).toEqual({ status: "no-candidate" });
  });

  it("reports reference-not-found, naming the exact missing filename, when a required reference can't be located anywhere", async () => {
    const files = [
      gathered("ryu/ryu.def", defText()),
      gathered("ryu/ryu.air", fixtureBytes("sample.air")),
      // .sff deliberately missing
      gathered("ryu/ryu.cns", fixtureBytes("sample.cns")),
    ];

    const result = await loadCharacterFromFolderFiles(files, testOptions);

    expect(result).toEqual({
      status: "reference-not-found",
      kind: "sff",
      referencedName: "ryu.sff",
    });
  });

  it("reports reference-ambiguous, naming the reference and listing candidates, when two files share the referenced basename", async () => {
    const sffA = gathered("a/ryu.sff", fixtureBytes("v1-basic.sff"));
    const sffB = gathered("b/ryu.sff", fixtureBytes("v1-basic.sff"));
    const files = [
      gathered("ryu/ryu.def", defText()),
      gathered("ryu/ryu.air", fixtureBytes("sample.air")),
      sffA,
      sffB,
      gathered("ryu/ryu.cns", fixtureBytes("sample.cns")),
    ];

    const result = await loadCharacterFromFolderFiles(files, testOptions);

    expect(result).toEqual({
      status: "reference-ambiguous",
      kind: "sff",
      referencedName: "ryu.sff",
      candidates: [sffA, sffB],
    });
  });

  it("returns a read-error naming the offending file when a resolved required file cannot be read", async () => {
    const options: CharacterFileInputOptions = {
      ...testOptions,
      readFileBytes: async (file) => {
        if (file.name === "ryu.sff")
          throw new Error("simulated unreadable file");
        return readFileAsBytes(file);
      },
    };

    const result = await loadCharacterFromFolderFiles(
      completeFolder(),
      options,
    );

    expect(result.status).toBe("read-error");
    if (result.status !== "read-error") throw new Error("expected read-error");
    expect(result.error.kind).toBe("sff");
    expect(result.error.fileName).toBe("ryu.sff");
    expect(result.error.message).toContain("simulated unreadable file");
  });

  it("returns a bridge-error with the module's message when the resolved files' contents are malformed", async () => {
    const files = [
      gathered("ryu/ryu.def", defText()),
      gathered("ryu/ryu.air", fixtureBytes("sample.air")),
      gathered("ryu/ryu.sff", "not a valid sff file"),
      gathered("ryu/ryu.cns", fixtureBytes("sample.cns")),
    ];

    const result = await loadCharacterFromFolderFiles(files, testOptions);

    expect(result.status).toBe("bridge-error");
    if (result.status !== "bridge-error")
      throw new Error("expected bridge-error");
    expect(result.message).toContain("sprite");
  });

  it("loadCharacterFromChosenDef loads directly from an already-chosen .def entry, for the multi-def picker flow", async () => {
    const folder = completeFolder();
    const chosen = folder[0];

    const result = await loadCharacterFromChosenDef(
      chosen,
      folder,
      testOptions,
    );

    expect(result.status).toBe("success");
  });
});
