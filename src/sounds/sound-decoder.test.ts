import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { parseSndTable } from "./snd-file.ts";
import { snd, wav } from "./snd-fixtures.ts";
import { decodeSound, resetSoundDecoderForTests } from "./sound-decoder.ts";

// Real `snd` WASM (public/wasm/snd/, gitignored, fetched by
// `npm run wasm:download -- <version> --repo openkakutou/snd --out public/wasm/snd`).
const sndDir = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "public",
  "wasm",
  "snd",
);
const testOptions = {
  fetchWasmExecSource: async () =>
    readFileSync(path.join(sndDir, "wasm_exec.js"), "utf-8"),
  fetchWasmBytes: async () =>
    new Uint8Array(readFileSync(path.join(sndDir, "snd.wasm"))),
};

beforeEach(() => resetSoundDecoderForTests());

function entryOf(bytes: Uint8Array, index: number) {
  const parsed = parseSndTable(bytes);
  if (!parsed.ok) throw new Error(parsed.error);
  const entry = parsed.entries[index];
  if (entry === undefined) throw new Error("no such entry");
  return { entry, version: parsed.version };
}

describe("decodeSound", () => {
  it("decodes one sound of a file through snd's WASM build, to the samples its audio holds", async () => {
    const bytes = snd([
      { group: 0, sample: 0, blob: wav({ frames: 2 }) },
      {
        group: 5,
        sample: 2,
        blob: wav({ rate: 22050, channels: 2, bits: 16, frames: 3 }),
      },
    ]);
    const { entry } = entryOf(bytes, 1);
    const result = await decodeSound(bytes, entry, testOptions);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sampleRate).toBe(22050);
    expect(result.channels).toBe(2);
    expect(result.bitsPerSample).toBe(16);
    // The fixture's audio bytes are all 7: 0x0707 as a 16-bit sample.
    expect(Array.from(result.pcm)).toEqual([
      1799, 1799, 1799, 1799, 1799, 1799,
    ]);
  });

  it("decodes an 8-bit sound to 16-bit samples", async () => {
    const bytes = snd([
      { group: 1, sample: 1, blob: wav({ bits: 8, frames: 2 }) },
    ]);
    const result = await decodeSound(
      bytes,
      entryOf(bytes, 0).entry,
      testOptions,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.bitsPerSample).toBe(8);
    // 8-bit samples are unsigned, centred on 128: (7 - 128) << 8.
    expect(Array.from(result.pcm)).toEqual([-30976, -30976]);
  });

  it("gives the reason snd refuses a sound, not a thrown error", async () => {
    const bytes = snd([{ group: 1, sample: 1, blob: wav({ tag: 85 }) }]);
    const result = await decodeSound(
      bytes,
      entryOf(bytes, 0).entry,
      testOptions,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe(
      "unsupported WAVE format tag 85 (only PCM is supported)",
    );
  });

  it("says an external file reference of a v2 file cannot be followed", async () => {
    const blob = Array.from(new TextEncoder().encode("hit.wav\0"));
    const bytes = snd([{ group: 1, sample: 1, blob }], 2);
    const result = await decodeSound(
      bytes,
      entryOf(bytes, 0).entry,
      testOptions,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe(
      'external file "hit.wav": entry references an external file but no external file opener was provided',
    );
  });

  it("reports the failure to load the module instead of throwing", async () => {
    const bytes = snd([{ group: 1, sample: 1, blob: wav({}) }]);
    const result = await decodeSound(bytes, entryOf(bytes, 0).entry, {
      fetchWasmExecSource: async () => {
        throw new Error("offline");
      },
      fetchWasmBytes: testOptions.fetchWasmBytes,
    });
    expect(result).toEqual({ ok: false, error: "offline" });
  });
});
