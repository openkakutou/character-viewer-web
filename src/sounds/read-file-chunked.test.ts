import { describe, expect, it } from "vitest";
import { readFileChunked } from "./read-file-chunked.ts";

describe("readFileChunked", () => {
  it("reads a whole file, however many pieces it takes", async () => {
    const source = new Uint8Array(1000).map((_, index) => index % 251);
    const file = new File([source as BlobPart], "big.snd");
    const bytes = await readFileChunked(file, 64);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes)).toEqual(Array.from(source));
  });

  it("reads an empty file", async () => {
    const bytes = await readFileChunked(new File([], "empty.snd"), 64);
    expect(bytes.length).toBe(0);
  });

  it("reads a file smaller than a piece, and one that is exactly pieces", async () => {
    const small = await readFileChunked(
      new File([new Uint8Array([1, 2, 3]) as BlobPart], "a"),
      64,
    );
    expect(Array.from(small)).toEqual([1, 2, 3]);
    const exact = await readFileChunked(
      new File([new Uint8Array(128).fill(9) as BlobPart], "b"),
      64,
    );
    expect(exact.length).toBe(128);
    expect(exact.every((byte) => byte === 9)).toBe(true);
  });

  it("gives up with the reader's error when a piece cannot be read", async () => {
    const file = new File([new Uint8Array(10) as BlobPart], "bad.snd");
    // A reader that fails: stub FileReader once.
    const original = globalThis.FileReader;
    class Failing {
      error = new Error("denied");
      onerror: (() => void) | null = null;
      onload: (() => void) | null = null;
      readAsArrayBuffer(): void {
        queueMicrotask(() => this.onerror?.());
      }
    }
    globalThis.FileReader = Failing as unknown as typeof FileReader;
    try {
      await expect(readFileChunked(file, 4)).rejects.toThrow("denied");
    } finally {
      globalThis.FileReader = original;
    }
  });

  it("tells how far it is after each piece, up to the whole file", async () => {
    const file = new File([new Uint8Array(150) as BlobPart], "big.snd");
    const seen: [number, number][] = [];
    await readFileChunked(file, 64, (done, total) => seen.push([done, total]));
    expect(seen).toEqual([
      [64, 150],
      [128, 150],
      [150, 150],
    ]);
  });
});
