// Hand-made `.snd` files for the sound tests: a PCM WAVE blob, and a file of
// sounds in the layout snd's v1.go and v2.go read.
const encoder = new TextEncoder();

export function u32(value: number): number[] {
  return [
    value & 0xff,
    (value >> 8) & 0xff,
    (value >> 16) & 0xff,
    (value >>> 24) & 0xff,
  ];
}

export function u16(value: number): number[] {
  return [value & 0xff, (value >> 8) & 0xff];
}

/** A PCM RIFF/WAVE blob. */
export function wav(options: {
  rate?: number;
  channels?: number;
  bits?: number;
  frames?: number;
  tag?: number;
}): number[] {
  const rate = options.rate ?? 11025;
  const channels = options.channels ?? 1;
  const bits = options.bits ?? 16;
  const frames = options.frames ?? 4;
  const data = frames * channels * (bits / 8);
  const fmt = [
    ...u16(options.tag ?? 1),
    ...u16(channels),
    ...u32(rate),
    ...u32(rate * channels * (bits / 8)),
    ...u16(channels * (bits / 8)),
    ...u16(bits),
  ];
  return [
    ...encoder.encode("RIFF"),
    ...u32(4 + 8 + fmt.length + 8 + data),
    ...encoder.encode("WAVE"),
    ...encoder.encode("fmt "),
    ...u32(fmt.length),
    ...fmt,
    ...encoder.encode("data"),
    ...u32(data),
    ...new Array<number>(data).fill(7),
  ];
}

export interface SndFixtureEntry {
  group: number;
  sample: number;
  blob: number[];
}

/** A .snd file: signature, version bytes, count, first offset, then one 16-byte subheader and its blob per entry. */
export function snd(entries: SndFixtureEntry[], version = 1): Uint8Array {
  const header = [
    ...encoder.encode("ElecbyteSnd\0"),
    version,
    0,
    0,
    0,
    ...u32(entries.length),
    ...u32(24),
  ];
  const bytes = [...header];
  let offset = 24;
  entries.forEach((entry, index) => {
    const next =
      index === entries.length - 1 ? 0 : offset + 16 + entry.blob.length;
    bytes.push(
      ...u32(next),
      ...u32(entry.blob.length),
      ...u32(entry.group),
      ...u32(entry.sample),
    );
    // One by one: a long sound is too many arguments for a single push.
    for (const byte of entry.blob) bytes.push(byte);
    offset += 16 + entry.blob.length;
  });
  return new Uint8Array(bytes);
}
