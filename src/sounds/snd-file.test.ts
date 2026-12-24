import { describe, expect, it } from "vitest";
import {
  type SndEntry,
  inspectSound,
  oneSoundFile,
  parseSndTable,
  playableWave,
} from "./snd-file.ts";
import { snd, u32, wav } from "./snd-fixtures.ts";

const encoder = new TextEncoder();

function entryAt(parsed: { entries: SndEntry[] }, index: number): SndEntry {
  const entry = parsed.entries[index];
  if (entry === undefined) throw new Error(`no entry ${index}`);
  return entry;
}

function table(bytes: Uint8Array) {
  const parsed = parseSndTable(bytes);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed;
}

describe("parseSndTable", () => {
  it("lists each sound with its group, its sample and where its audio is, without reading the audio", () => {
    const bytes = snd([
      { group: 0, sample: 0, blob: wav({ frames: 4 }) },
      { group: 5, sample: 2, blob: wav({ frames: 8 }) },
    ]);
    const parsed = table(bytes);
    expect(parsed.version).toBe(1);
    expect(parsed.entries.map((e) => [e.group, e.sample])).toEqual([
      [0, 0],
      [5, 2],
    ]);
    const first = parsed.entries[0];
    expect(first?.offset).toBe(24 + 16);
    expect(first?.length).toBe(wav({ frames: 4 }).length);
  });

  it("reads the version of a file from its header", () => {
    expect(
      table(snd([{ group: 0, sample: 0, blob: wav({}) }], 2)).version,
    ).toBe(2);
  });

  it("is empty for a file that declares no sound", () => {
    expect(table(snd([])).entries).toEqual([]);
  });

  it("refuses a file that is not a .snd, naming the signature it has", () => {
    const parsed = parseSndTable(encoder.encode("RIFF0000WAVEfmt 0000000000"));
    expect(parsed).toEqual({
      ok: false,
      error: 'not a .snd file: unexpected signature "RIFF0000WAVE"',
    });
  });

  it("refuses a file too short for its header", () => {
    const parsed = parseSndTable(encoder.encode("ElecbyteSnd\0"));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toMatch(/too short/);
  });

  it("refuses a table that ends before the count it declares", () => {
    const bytes = snd([{ group: 0, sample: 0, blob: wav({}) }]);
    // Declares two sounds, holds one.
    bytes[16] = 2;
    const parsed = parseSndTable(bytes);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toMatch(/ended after 1 of 2/);
  });

  it("refuses a table whose next pointer goes back to an entry it has read", () => {
    const bytes = snd([
      { group: 0, sample: 0, blob: wav({}) },
      { group: 0, sample: 1, blob: wav({}) },
    ]);
    // The first entry's next pointer points at the first entry itself.
    bytes.set(u32(24), 24);
    const parsed = parseSndTable(bytes);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toMatch(/cycle/);
  });

  it("refuses a table whose subheader lies past the end of the file", () => {
    const bytes = snd([{ group: 0, sample: 0, blob: wav({}) }]);
    bytes.set(u32(1_000_000), 20);
    const parsed = parseSndTable(bytes);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toMatch(/truncated/);
  });
});

describe("inspectSound", () => {
  function inspect(blob: number[], version = 1) {
    const bytes = snd([{ group: 1, sample: 1, blob }], version);
    const parsed = table(bytes);
    return inspectSound(bytes, entryAt(parsed, 0), parsed.version);
  }

  it("reads the format and the length of a PCM sound from its header alone", () => {
    expect(
      inspect(wav({ rate: 22050, channels: 2, bits: 16, frames: 22050 })),
    ).toEqual({
      ok: true,
      format: {
        sampleRate: 22050,
        channels: 2,
        bitsPerSample: 16,
        frames: 22050,
      },
    });
    expect(
      inspect(wav({ rate: 11025, channels: 1, bits: 8, frames: 100 })),
    ).toEqual({
      ok: true,
      format: { sampleRate: 11025, channels: 1, bitsPerSample: 8, frames: 100 },
    });
  });

  it("says why a sound cannot be decoded, in the words of snd's own decoder", () => {
    expect(
      inspect(
        encoder.encode("not audio at all").slice() as unknown as number[],
      ),
    ).toEqual({
      ok: false,
      error: "audio data is not a valid RIFF/WAVE blob",
    });
    expect(inspect(wav({ tag: 85 }))).toEqual({
      ok: false,
      error: "unsupported WAVE format tag 85 (only PCM is supported)",
    });
    expect(inspect(wav({ bits: 24 }))).toEqual({
      ok: false,
      error:
        "unsupported bit depth 24 (only 8-bit and 16-bit PCM are supported)",
    });
    expect(inspect(wav({ channels: 0 }))).toEqual({
      ok: false,
      error: "invalid channel count 0",
    });
  });

  it("says a chunk is missing, and a chunk cut before the audio", () => {
    const cutInFmt = wav({ frames: 4 }).slice(0, 30);
    expect(inspect(cutInFmt)).toEqual({
      ok: false,
      error: 'truncated "fmt " chunk',
    });

    const noFmt = [
      ...encoder.encode("RIFF"),
      ...u32(4),
      ...encoder.encode("WAVE"),
    ];
    expect(inspect(noFmt)).toEqual({ ok: false, error: "missing fmt chunk" });
  });

  it("plays what is there of a data chunk that the file cuts short, as the game does", () => {
    const cut = wav({ frames: 4 });
    cut.length -= 3;
    expect(inspect(cut)).toEqual({
      ok: true,
      format: { sampleRate: 11025, channels: 1, bitsPerSample: 16, frames: 2 },
    });
  });

  it("ignores a chunk after the audio that the file cuts short (a LIST or an ID3 tag), and an odd byte of 16-bit data", () => {
    const withTag = [
      ...wav({ frames: 4 }),
      ...encoder.encode("LIST"),
      ...u32(500),
      ...encoder.encode("INFO"),
    ];
    expect(inspect(withTag)).toMatchObject({
      ok: true,
      format: { frames: 4 },
    });
    const odd = wav({ frames: 4 });
    odd.push(9);
    // the data chunk now claims 8 bytes, the file holds 9: nothing is wrong
    expect(inspect(odd)).toMatchObject({ ok: true });
    const oddData = wav({ frames: 4 });
    oddData[40] = 7; // data size 7, not a multiple of 2
    expect(inspect(oddData)).toMatchObject({ ok: true, format: { frames: 3 } });
  });

  it("says an external file reference of a v2 file cannot be followed here", () => {
    const blob = Array.from(encoder.encode("sounds/hit.wav\0"));
    expect(inspect(blob, 2)).toEqual({
      ok: false,
      error:
        'external file "sounds/hit.wav": entry references an external file but no external file opener was provided',
    });
  });

  it("does not take a v1 path-like payload for an external file", () => {
    const blob = Array.from(encoder.encode("sounds/hit.wav\0"));
    expect(inspect(blob, 1)).toEqual({
      ok: false,
      error: "audio data is not a valid RIFF/WAVE blob",
    });
  });

  it("says the audio runs past the end of the file", () => {
    const bytes = snd([{ group: 1, sample: 1, blob: wav({}) }]);
    const parsed = table(bytes);
    const entry = { ...entryAt(parsed, 0), length: 10_000 };
    expect(inspectSound(bytes, entry, 1)).toEqual({
      ok: false,
      error: "reading 10000 bytes of audio data: unexpected end of file",
    });
  });
});

describe("oneSoundFile", () => {
  it("makes a .snd of just one sound, keeping the version bytes, that parses back to that sound", () => {
    const bytes = snd(
      [
        { group: 0, sample: 0, blob: wav({ frames: 4 }) },
        { group: 7, sample: 3, blob: wav({ frames: 8 }) },
      ],
      2,
    );
    const parsed = table(bytes);
    const single = oneSoundFile(bytes, entryAt(parsed, 1));
    const again = table(single);
    expect(again.version).toBe(2);
    expect(again.entries).toHaveLength(1);
    expect([again.entries[0]?.group, again.entries[0]?.sample]).toEqual([7, 3]);
    expect(Array.from(single.slice(entryAt(again, 0).offset))).toEqual(
      wav({ frames: 8 }),
    );
  });
});

describe("playableWave", () => {
  it("is the blob itself when it is clean", () => {
    const blob = Uint8Array.from(wav({ frames: 4 }));
    expect(playableWave(blob)).toBe(blob);
  });

  it("cuts a trailing chunk the file leaves half, and says in the headers what is left", () => {
    const blob = Uint8Array.from([
      ...wav({ frames: 4 }),
      ...encoder.encode("LIST"),
      ...u32(500),
      ...encoder.encode("INFO"),
    ]);
    const repaired = playableWave(blob);
    expect(repaired.length).toBe(wav({ frames: 4 }).length);
    expect(Array.from(repaired.subarray(0, 4))).toEqual(
      Array.from(encoder.encode("RIFF")),
    );
    expect(new DataView(repaired.buffer).getUint32(4, true)).toBe(
      repaired.length - 8,
    );
  });

  it("gives a data chunk that the file cuts short, or of an odd size in 16 bits, the size that is there", () => {
    const cut = Uint8Array.from(wav({ frames: 4 }));
    const short = playableWave(cut.subarray(0, cut.length - 3));
    expect(new DataView(short.buffer).getUint32(40, true)).toBe(4);
    expect(short.length).toBe(44 + 4);
  });
});
