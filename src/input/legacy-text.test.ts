import { describe, expect, it } from "vitest";
import { toUtf8 } from "./legacy-text.ts";

describe("toUtf8", () => {
  it("returns text that is already valid UTF-8 untouched, plain ASCII included", () => {
    const ascii = new TextEncoder().encode("name = abc");
    const utf8 = new TextEncoder().encode("name = 波動拳");
    expect(toUtf8(ascii)).toBe(ascii);
    expect(toUtf8(utf8)).toBe(utf8);
  });

  it("turns Shift-JIS text into UTF-8, so that a name is the text it is", () => {
    const shiftJis = new Uint8Array([0x94, 0x67, 0x93, 0xae, 0x8c, 0x9d]);
    expect(new TextDecoder().decode(toUtf8(shiftJis))).toBe("波動拳");
  });

  it("keeps the ASCII around Shift-JIS bytes as it was", () => {
    const mixed = new Uint8Array([
      ...new TextEncoder().encode('name = "'),
      0x94,
      0x67,
      0x93,
      0xae,
      ...new TextEncoder().encode('"\r\n'),
    ]);
    expect(new TextDecoder().decode(toUtf8(mixed))).toBe('name = "波動"\r\n');
  });
});
