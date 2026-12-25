import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type SpriteSheet,
  actionSpans,
  closeSheet,
  controllersPending,
  loadCharacter,
  loadControllers,
  resetWasmBridgeForTests,
  resolveSpritePixels,
  stateSpans,
  warmUpWasm,
} from "./bridge.ts";

// The real WASM assets (public/wasm/, gitignored) are fetched via
// `npm run wasm:download` before tests run in this environment. There is no
// running dev server under jsdom, so the fetch effects are injected as
// Node-backed stubs instead — see .vibe/decisions/002-wasm-bridge-loading-and-result-shape.md.
const publicWasmDir = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "public",
  "wasm",
);
const testOptions = {
  fetchWasmExecSource: async () =>
    readFileSync(path.join(publicWasmDir, "wasm_exec.js"), "utf-8"),
  fetchWasmBytes: async () =>
    new Uint8Array(readFileSync(path.join(publicWasmDir, "character.wasm"))),
};

const testdataDir = path.resolve(import.meta.dirname, "testdata");
function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(path.join(testdataDir, name)));
}

// Wrapped in `new Uint8Array(...)`: under Vitest's jsdom environment,
// TextEncoder is a Node-realm polyfill, so its output otherwise fails
// jsdom-realm `instanceof Uint8Array` checks (including the WASM module's
// own argument validation) despite being a genuine byte buffer.
function textBytes(text: string): Uint8Array {
  return new Uint8Array(new TextEncoder().encode(text));
}

const defBytes = textBytes(
  "[Info]\nname = Bridge Test Character\nauthor = Someone\n",
);
const airBytes = fixture("sample.air");
const sffBytes = fixture("v1-basic.sff");
const cnsBytes = fixture("sample.cns");

beforeEach(() => {
  resetWasmBridgeForTests();
});

/** Watches a function of the library, once it is loaded. */
function watchLibrary(name: string) {
  const library = (
    globalThis as unknown as {
      OpenKakutouCharacter: Record<string, (...args: unknown[]) => unknown>;
    }
  ).OpenKakutouCharacter;
  return vi.spyOn(library, name);
}

describe("loadCharacter without the controllers", () => {
  it("leaves every state's controllers empty and counts them", async () => {
    const result = await loadCharacter(
      defBytes,
      airBytes,
      sffBytes,
      cnsBytes,
      null,
      null,
      testOptions,
    );
    if (!result.ok) throw new Error("expected ok result");

    const [standing] = result.character.stateDefs;
    expect(standing?.controllers).toEqual([]);
    expect(standing?.controllerCount).toBe(2);
  });

  it("reads them once, whatever the number of callers, and keeps the answer", async () => {
    const result = await loadCharacter(
      defBytes,
      airBytes,
      sffBytes,
      cnsBytes,
      null,
      null,
      testOptions,
    );
    if (!result.ok) throw new Error("expected ok result");

    expect(controllersPending(result.character)).toBe(true);
    const first = loadControllers(result.character, testOptions);
    const second = loadControllers(result.character, testOptions);
    expect(second).toBe(first);
    expect(controllersPending(result.character)).toBe(false);
    await first;
    const states = result.character.stateDefs;
    expect(states[0]?.controllers).toHaveLength(2);
    expect(loadControllers(result.character, testOptions)).toBe(first);
    expect(result.character.stateDefs).toBe(states);
  });

  it("reads the state files alone for them: the character is not loaded again", async () => {
    const result = await loadCharacter(
      defBytes,
      airBytes,
      sffBytes,
      cnsBytes,
      null,
      null,
      testOptions,
    );
    if (!result.ok) throw new Error("expected ok result");
    const loads = watchLibrary("load");

    await loadControllers(result.character, testOptions);

    expect(loads).not.toHaveBeenCalled();
    const [holding] = result.character.stateDefs[0]?.controllers ?? [];
    expect(holding).toEqual({
      type: "ChangeState",
      triggers: ['Command = "holdback"', "StateType = S"],
      triggerNumbers: [1, 2],
      parameters: { ctrl: "0", value: "10" },
    });
    loads.mockRestore();
  });

  it("has nothing to read, and leaves as it is, a character that loadCharacter did not make", async () => {
    const own = { stateDefs: [], commands: { states: [] } };
    const stranger = own as unknown as Parameters<typeof loadControllers>[0];

    expect(await loadControllers(stranger, testOptions)).toEqual({ ok: true });
    expect(stranger.stateDefs).toBe(own.stateDefs);
  });
});

describe("loadCharacter", () => {
  it("loads and instantiates the WASM module and returns a typed character for valid input", async () => {
    const result = await loadCharacter(
      defBytes,
      airBytes,
      sffBytes,
      cnsBytes,
      null,
      null,
      testOptions,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok result");

    expect(result.character.name).toBe("Bridge Test Character");
    expect(result.character.animations).toHaveLength(2);
    expect(result.character.sprites).toHaveLength(1);
    expect(result.character.stateDefs).toHaveLength(4);
  });

  it("maps every JSON field of a non-trivial animation to its typed shape", async () => {
    const result = await loadCharacter(
      defBytes,
      airBytes,
      sffBytes,
      cnsBytes,
      null,
      null,
      testOptions,
    );
    if (!result.ok) throw new Error("expected ok result");

    const [walk, stance] = result.character.animations;
    expect(walk).toEqual({
      number: 200,
      loopStart: 3,
      frames: [
        {
          group: 0,
          image: 0,
          x: 0,
          y: 0,
          time: 5,
          flip: "",
          blend: "",
          clsn1: [],
          clsn2: [{ left: -6, top: -92, right: 6, bottom: 0 }],
        },
        {
          group: 0,
          image: 1,
          x: 5,
          y: -2,
          time: 4,
          flip: "H",
          blend: "",
          clsn1: [],
          clsn2: [{ left: -6, top: -92, right: 6, bottom: 0 }],
        },
        {
          group: 0,
          image: 2,
          x: 0,
          y: 0,
          time: 3,
          flip: "",
          blend: "A",
          clsn1: [{ left: -3, top: -73, right: 15, bottom: -1 }],
          clsn2: [{ left: -6, top: -92, right: 6, bottom: 0 }],
        },
        {
          group: 0,
          image: 3,
          x: 0,
          y: 0,
          time: 6,
          flip: "",
          blend: "",
          clsn1: [],
          clsn2: [{ left: -6, top: -92, right: 6, bottom: 0 }],
        },
      ],
    });
    expect(stance).toEqual({
      number: 201,
      loopStart: 0,
      frames: [
        {
          group: 0,
          image: 0,
          x: 0,
          y: 0,
          time: 10,
          flip: "HV",
          blend: "AS",
          clsn1: [],
          clsn2: [],
        },
      ],
    });
  });

  it("maps sprite groups and state defs (including controllers, once read) to their typed shape", async () => {
    const result = await loadCharacter(
      defBytes,
      airBytes,
      sffBytes,
      cnsBytes,
      null,
      null,
      testOptions,
    );
    if (!result.ok) throw new Error("expected ok result");

    expect(result.character.sprites[0]).toEqual({
      index: 0,
      sprites: [
        {
          group: 0,
          image: 0,
          width: 57,
          height: 103,
          axisX: 25,
          axisY: 99,
          palette: 0,
        },
      ],
    });

    const loaded = await loadControllers(result.character, testOptions);
    expect(loaded).toEqual({ ok: true });
    const [standing] = result.character.stateDefs;
    expect(standing.number).toBe(0);
    expect(standing.type).toBe("S");
    expect(standing.moveType).toBe("I");
    expect(standing.physics).toBe("S");
    expect(standing.ctrl).toBe(true);
    // toMatchObject: the library also sends fields this app does not read.
    expect(standing.controllers).toMatchObject([
      {
        type: "ChangeState",
        triggers: ['Command = "holdback"', "StateType = S"],
        parameters: { ctrl: "0", value: "10" },
      },
      { type: "VelSet", triggers: [], parameters: { x: "0", y: "0" } },
    ]);
    // A literal "anim" value never populates headerExprs — see the next
    // test for the expression case this escape hatch exists for.
    expect(standing.headerExprs).toEqual({});
  });

  it("surfaces a Statedef's unevaluated header expression (e.g. a trigger-based \"anim\") via headerExprs, needed by item 009's Special Moves list", async () => {
    const result = await loadCharacter(
      defBytes,
      airBytes,
      sffBytes,
      cnsBytes,
      null,
      null,
      testOptions,
    );
    if (!result.ok) throw new Error("expected ok result");

    const conditionalAnim = result.character.stateDefs.find(
      (stateDef) => stateDef.number === 300,
    );
    expect(conditionalAnim).toBeDefined();
    // The typed "anim" field is left at its zero value since the source
    // held a trigger expression, not a literal integer — the raw text
    // survives in headerExprs instead.
    expect(conditionalAnim?.anim).toBe(0);
    expect(conditionalAnim?.headerExprs).toEqual({
      anim: "ifelse(life < 500, 200, 201)",
    });
  });

  it("returns a typed error instead of throwing when the sprite bytes are malformed", async () => {
    const garbageSffBytes = textBytes("this is not a valid .sff file");

    const result = await loadCharacter(
      defBytes,
      airBytes,
      garbageSffBytes,
      cnsBytes,
      null,
      null,
      testOptions,
    );

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected error result");
    expect(result.error).toContain("sprite");
  });

  it("frees the sheet of a character it could not load", async () => {
    await openedSheet();
    const closes = watchLibrary("closeSff");

    const garbage = textBytes("this is not a valid .sff file");
    const result = await loadCharacter(
      defBytes,
      airBytes,
      garbage,
      cnsBytes,
      null,
      null,
      testOptions,
    );

    expect(result.ok).toBe(false);
    await vi.waitFor(() => expect(closes).toHaveBeenCalledTimes(1));
    expect(closes.mock.results[0]?.value).toEqual({
      closed: true,
      error: null,
    });
    closes.mockRestore();
  });

  it("returns a typed error instead of throwing when every buffer is empty", async () => {
    const empty = new Uint8Array(0);

    const result = await loadCharacter(
      empty,
      empty,
      empty,
      empty,
      null,
      null,
      testOptions,
    );

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected error result");
    expect(typeof result.error).toBe("string");
    expect(result.error.length).toBeGreaterThan(0);
  });

  it("still returns a correct result after a prior call reported an error", async () => {
    const garbageSffBytes = textBytes("garbage");
    const errorResult = await loadCharacter(
      defBytes,
      airBytes,
      garbageSffBytes,
      cnsBytes,
      null,
      null,
      testOptions,
    );
    expect(errorResult.ok).toBe(false);

    const okResult = await loadCharacter(
      defBytes,
      airBytes,
      sffBytes,
      cnsBytes,
      null,
      null,
      testOptions,
    );

    expect(okResult.ok).toBe(true);
    if (!okResult.ok) throw new Error("expected ok result");
    expect(okResult.character.name).toBe("Bridge Test Character");
  });

  it("threads full CharacterInfo metadata (author, referenced file names) through to the typed result", async () => {
    const defWithMetadataBytes = textBytes(
      "[Info]\nname = Metadata Test\nauthor = Jane Doe\n[Files]\nsprite = kfm.sff\nanim = kfm.air\nsound = kfm.snd\ncmd = kfm.cmd\ncns = kfm.cns\nst1 = kfm1.st\nst2 = kfm2.st\n",
    );

    const result = await loadCharacter(
      defWithMetadataBytes,
      airBytes,
      sffBytes,
      cnsBytes,
      null,
      null,
      testOptions,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok result");
    expect(result.character.author).toBe("Jane Doe");
    expect(result.character.spriteFile).toBe("kfm.sff");
    expect(result.character.animationFile).toBe("kfm.air");
    expect(result.character.soundFile).toBe("kfm.snd");
    expect(result.character.commandFile).toBe("kfm.cmd");
    expect(result.character.constantsFile).toBe("kfm.cns");
    expect(result.character.stateFiles).toEqual(["kfm1.st", "kfm2.st"]);
  });

  it("defaults metadata fields to empty string/array, never null or undefined, when the .def omits them", async () => {
    const result = await loadCharacter(
      defBytes,
      airBytes,
      sffBytes,
      cnsBytes,
      null,
      null,
      testOptions,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok result");
    expect(result.character.spriteFile).toBe("");
    expect(result.character.animationFile).toBe("");
    expect(result.character.soundFile).toBe("");
    expect(result.character.commandFile).toBe("");
    expect(result.character.constantsFile).toBe("");
    expect(result.character.stateFiles).toEqual([]);
  });

  it("reuses the same WASM instantiation across repeated calls instead of re-fetching", async () => {
    let wasmExecFetchCount = 0;
    let wasmBytesFetchCount = 0;
    const countingOptions = {
      fetchWasmExecSource: async () => {
        wasmExecFetchCount++;
        return testOptions.fetchWasmExecSource();
      },
      fetchWasmBytes: async () => {
        wasmBytesFetchCount++;
        return testOptions.fetchWasmBytes();
      },
    };

    await loadCharacter(
      defBytes,
      airBytes,
      sffBytes,
      cnsBytes,
      null,
      null,
      countingOptions,
    );
    await loadCharacter(
      defBytes,
      airBytes,
      sffBytes,
      cnsBytes,
      null,
      null,
      countingOptions,
    );

    expect(wasmExecFetchCount).toBe(1);
    expect(wasmBytesFetchCount).toBe(1);
  });
});

describe("a module that cannot be had", () => {
  const broken = {
    ...testOptions,
    fetchWasmBytes: async () => {
      throw new Error("no network");
    },
  };

  it("is a typed error for a load, and the next one tries again", async () => {
    const load = (options: typeof testOptions) =>
      loadCharacter(
        defBytes,
        airBytes,
        fixture("v1-basic.sff"),
        cnsBytes,
        null,
        null,
        options,
      );

    expect(await load(broken)).toEqual({ ok: false, error: "no network" });
    expect((await load(testOptions)).ok).toBe(true);
  });

  it("is a typed error for the states, which can be asked again", async () => {
    const loaded = await loadCharacter(
      defBytes,
      airBytes,
      sffBytes,
      cnsBytes,
      null,
      null,
      testOptions,
    );
    if (!loaded.ok) throw new Error("expected ok result");
    resetWasmBridgeForTests();

    expect(await loadControllers(loaded.character, broken)).toEqual({
      ok: false,
      error: "no network",
    });
    expect(controllersPending(loaded.character)).toBe(true);
    expect(await loadControllers(loaded.character, testOptions)).toEqual({
      ok: true,
    });
  });
});

describe("warmUpWasm", () => {
  it("loads the module ahead, so that the first loadCharacter does not fetch it again", async () => {
    let bytesFetches = 0;
    const countingOptions = {
      fetchWasmExecSource: testOptions.fetchWasmExecSource,
      fetchWasmBytes: async () => {
        bytesFetches++;
        return testOptions.fetchWasmBytes();
      },
    };
    warmUpWasm(countingOptions);
    const result = await loadCharacter(
      defBytes,
      airBytes,
      sffBytes,
      cnsBytes,
      null,
      null,
      countingOptions,
    );
    expect(result.ok).toBe(true);
    expect(bytesFetches).toBe(1);
  });

  it("leaves a failed warm-up to the first real call, which tries again", async () => {
    warmUpWasm({
      fetchWasmExecSource: async () => {
        throw new Error("offline");
      },
      fetchWasmBytes: testOptions.fetchWasmBytes,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const result = await loadCharacter(
      defBytes,
      airBytes,
      sffBytes,
      cnsBytes,
      null,
      null,
      testOptions,
    );
    expect(result.ok).toBe(true);
  });

  it("fetches the glue and the binary at once, not one after the other", async () => {
    const order: string[] = [];
    await loadCharacter(defBytes, airBytes, sffBytes, cnsBytes, null, null, {
      fetchWasmExecSource: async () => {
        order.push("exec:start");
        await new Promise((resolve) => setTimeout(resolve, 5));
        order.push("exec:end");
        return testOptions.fetchWasmExecSource();
      },
      fetchWasmBytes: async () => {
        order.push("bytes:start");
        return testOptions.fetchWasmBytes();
      },
    });
    expect(order.indexOf("bytes:start")).toBeLessThan(
      order.indexOf("exec:end"),
    );
  });
});

/** The sheet of the fixture, as loading a character leaves it: open. */
async function openedSheet(): Promise<SpriteSheet> {
  const result = await loadCharacter(
    defBytes,
    airBytes,
    sffBytes,
    cnsBytes,
    null,
    null,
    testOptions,
  );
  if (!result.ok) throw new Error("expected ok result");
  return result.sheet;
}

describe("resolveSpritePixels", () => {
  let sheet: SpriteSheet;
  beforeEach(async () => {
    sheet = await openedSheet();
  });

  it("decodes a real sprite's pixels at its correct dimensions", async () => {
    const [result] = await resolveSpritePixels(sheet, [[0, 0]], null);

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok result");
    expect(result.width).toBe(57);
    expect(result.height).toBe(103);
    expect(result.pixels).toBeInstanceOf(Uint8Array);
    expect(result.pixels.length).toBe(57 * 103 * 4);
  });

  it("returns one typed result per request, in the same order", async () => {
    const results = await resolveSpritePixels(
      sheet,
      [
        [0, 0],
        [999, 999],
      ],
      null,
    );

    expect(results).toHaveLength(2);
    expect(results[0].ok).toBe(true);
    expect(results[1].ok).toBe(false);
  });

  it("returns a distinguishable error for a sprite that doesn't exist, instead of throwing", async () => {
    const [result] = await resolveSpritePixels(sheet, [[999, 999]], null);

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected error result");
    expect(result.error).toContain("sprite not found");
  });

  it("says a sheet that was closed is not open, and still answers for another", async () => {
    const other = await openedSheet();
    closeSheet(sheet);

    const [closed] = await resolveSpritePixels(sheet, [[0, 0]], null);
    const [open] = await resolveSpritePixels(other, [[0, 0]], null);

    expect(closed).toEqual({
      ok: false,
      error: "the sprite sheet is closed",
    });
    expect(open?.ok).toBe(true);
  });
});

describe("resolveSpritePixels asked together", () => {
  let sheet: SpriteSheet;
  beforeEach(async () => {
    sheet = await openedSheet();
  });

  it("gives the sheet to the module once for the calls of one tick, each its own results", async () => {
    await resolveSpritePixels(sheet, [[0, 0]], null);
    const calls = watchLibrary("resolveSprites");

    const [one, two] = await Promise.all([
      resolveSpritePixels(sheet, [[0, 0]], null),
      resolveSpritePixels(
        sheet,
        [
          [999, 999],
          [0, 0],
        ],
        null,
      ),
    ]);

    expect(calls).toHaveBeenCalledTimes(1);
    expect(one?.map((entry) => entry.ok)).toEqual([true]);
    expect(two?.map((entry) => entry.ok)).toEqual([false, true]);
    calls.mockRestore();
  });

  it("keeps apart the calls that do not share a palette", async () => {
    await resolveSpritePixels(sheet, [[0, 0]], null);
    const calls = watchLibrary("resolveSprites");
    const act = new Uint8Array(768);

    await Promise.all([
      resolveSpritePixels(sheet, [[0, 0]], null),
      resolveSpritePixels(sheet, [[0, 0]], act),
    ]);

    expect(calls).toHaveBeenCalledTimes(2);
    calls.mockRestore();
  });
});

describe("stateSpans", () => {
  it("says on which lines of a .cns each state stands, from the library", async () => {
    const result = await stateSpans(
      textBytes(
        "; header\n[Statedef 0]\ntype = S\n\n[State 0, a]\ntype = Null\n\n[Statedef 200]\n",
      ),
      testOptions,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const states = result.spans.filter((span) => span.kind === "state");
    expect(states.map((span) => span.number)).toEqual([0, 200]);
    expect(states[0]).toMatchObject({
      headerLine: 2,
      startLine: 1,
      endLine: 6,
    });
    expect(states[1]?.headerLine).toBe(8);
  });

  it("gives the line of each controller of a state", async () => {
    const result = await stateSpans(
      textBytes(
        "[Statedef 192]\ntype = S\n\n[State 191, 1]\ntype = ChangeAnim\nvalue = 191\n\n[State 191, 2]\ntype = ChangeState\nvalue = 3109\n",
      ),
      testOptions,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spans[0]?.controllers?.map((c) => c.headerLine)).toEqual([
      4, 8,
    ]);
  });

  it("gives no span for an empty file, and no error", async () => {
    const result = await stateSpans(textBytes(""), testOptions);
    expect(result).toEqual({ ok: true, spans: [] });
  });
});

describe("actionSpans", () => {
  it("says on which lines each action of an .air stands, and its frames", async () => {
    const result = await actionSpans(
      textBytes(
        "[Begin Action 0]\nClsn2: 1\n Clsn2[0] = 0,0,1,1\n0,0, 0,0, 5\n0,1, 0,0, 5\n\n[Begin Action 5]\n0,0, 0,0, 5\n",
      ),
      testOptions,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spans.map((span) => span.number)).toEqual([0, 5]);
    expect(result.spans[0]?.frames.map((frame) => frame.line)).toEqual([4, 5]);
    expect(result.spans[0]?.frames[0]?.clsn[0]).toEqual({
      kind: "Clsn2",
      line: 2,
    });
    expect(result.spans[1]?.headerLine).toBe(7);
  });

  it("gives no span for an empty file, and no error", async () => {
    expect(await actionSpans(textBytes(""), testOptions)).toEqual({
      ok: true,
      spans: [],
    });
  });
});
