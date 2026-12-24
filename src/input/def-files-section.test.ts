import { describe, expect, it } from "vitest";
import {
  defaultPaletteFile,
  parseDefFileReferences,
  parseDefStateFiles,
} from "./def-files-section.ts";

describe("parseDefFileReferences", () => {
  it("reads the sprite/anim/cns keys from a [Files] section, ignoring [Info] and unrelated keys", () => {
    const src = `[Info]
name = "Kung Fu Man"
author = "Elecbyte"

[Files]
cmd = kfm.cmd
cns = kfm.cns
sprite = kfm.sff
anim = kfm.air
sound = kfm.snd
st1 = kfm_extra1.st
pal1 = kfm1.act
`;

    expect(parseDefFileReferences(src)).toEqual({
      spriteFile: "kfm.sff",
      animationFile: "kfm.air",
      constantsFile: "kfm.cns",
      commandFile: "kfm.cmd",
      modelFile: "",
    });
  });

  it("matches the section/key names case-insensitively, as real .def files do", () => {
    const src = `[FILES]
SPRITE = Kfm.SFF
Anim = kfm.AIR
CNS = kfm.CNS
`;

    expect(parseDefFileReferences(src)).toEqual({
      spriteFile: "Kfm.SFF",
      animationFile: "kfm.AIR",
      constantsFile: "kfm.CNS",
      commandFile: "",
      modelFile: "",
    });
  });

  it("leaves a key empty when the [Files] section doesn't set it (e.g. no .cns referenced at all)", () => {
    const src = `[Files]
sprite = kfm.sff
anim = kfm.air
`;

    expect(parseDefFileReferences(src)).toEqual({
      spriteFile: "kfm.sff",
      animationFile: "kfm.air",
      constantsFile: "",
      commandFile: "",
      modelFile: "",
    });
  });

  it("returns every field empty when there is no [Files] section at all", () => {
    const src = `[Info]
name = "No Files Section"
`;

    expect(parseDefFileReferences(src)).toEqual({
      spriteFile: "",
      animationFile: "",
      constantsFile: "",
      commandFile: "",
      modelFile: "",
    });
  });

  it("ignores a same-named key that appears outside the [Files] section", () => {
    const src = `[Info]
sprite = not-a-files-entry.sff

[Files]
sprite = kfm.sff
`;

    expect(parseDefFileReferences(src).spriteFile).toBe("kfm.sff");
  });

  it("strips a trailing comment from a referenced value, as .def files allow", () => {
    const src = `[Files]
sprite = kfm.sff ; the sprite sheet
`;

    expect(parseDefFileReferences(src).spriteFile).toBe("kfm.sff");
  });
});

describe("parseDefStateFiles", () => {
  it("lists st, st0 to st9 and stcommon as Ikemen GO reads them: st first, then the numbered ones in number order, stcommon last", () => {
    const src = `[Files]
cns = kfm.cns
stcommon = common1.cns
st2 = c.cns
st10 = z.cns
st = a.cns
st1 = b.cns
st0 = a0.cns
sprite = kfm.sff
`;

    expect(parseDefStateFiles(src)).toEqual([
      { key: "st", path: "a.cns" },
      { key: "st0", path: "a0.cns" },
      { key: "st1", path: "b.cns" },
      { key: "st2", path: "c.cns" },
      { key: "st10", path: "z.cns" },
      { key: "stcommon", path: "common1.cns" },
    ]);
  });

  it("matches the keys case-insensitively, strips comments and ignores empty values and other sections", () => {
    const src = `[Info]
st5 = not-here.cns

[FILES]
ST = Main.CNS ; the states
St1 =   
stcommon=
`;

    expect(parseDefStateFiles(src)).toEqual([{ key: "st", path: "Main.CNS" }]);
  });

  it("leaves out keys that only look like a state file, such as stand or state", () => {
    const src = `[Files]
stand = x.cns
state = y.cns
stx = z.cns
st = ok.cns
`;
    expect(parseDefStateFiles(src)).toEqual([{ key: "st", path: "ok.cns" }]);
  });

  it("returns nothing when the .def names no state file", () => {
    expect(parseDefStateFiles("[Files]\ncns = a.cns\n")).toEqual([]);
  });
});

describe("parseDefFileReferences: the model of a 3D character", () => {
  it("reads the model key, and leaves it empty for a sprite character", () => {
    const withModel = "[Files]\nanim = a.air\nmodel = hero.glb ; the body\n";
    expect(parseDefFileReferences(withModel).modelFile).toBe("hero.glb");
    expect(parseDefFileReferences("[Files]\nsprite = a.sff\n").modelFile).toBe(
      "",
    );
  });
});

describe("defaultPaletteFile", () => {
  it("is palette 1, whatever order the pal keys are written in and whatever pal.defaults says", () => {
    const def = `[Info]
Pal.Defaults = 4, 5, 6
[Files]
pal5 = act/e.act
pal4 = act/d.act
PAL1 = act/a.act ; the first one`;
    expect(defaultPaletteFile(def)).toBe("act/a.act");
  });

  it("rolls over to the lowest numbered palette when palette 1 is not named", () => {
    const def = "[Files]\npal7 = g.act\npal2 = b.act\n";
    expect(defaultPaletteFile(def)).toBe("b.act");
  });

  it("is null when the .def names no palette, or an empty one", () => {
    expect(defaultPaletteFile("[Files]\nsprite = a.sff\n")).toBeNull();
    expect(defaultPaletteFile("[Files]\npal1 =\n")).toBeNull();
  });
});
