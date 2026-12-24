// A `.snd` file read without decoding it: its table of sounds, and what each
// sound's header says of its audio. Source of the layout: github.com/openkakutou/snd
// `v1.go` and `v2.go` (`ParseV1`, `ParseV2`: a 24-byte header, the 12-byte
// signature "ElecbyteSnd\0", 4 version bytes, the sound count and the offset of
// the first sound, then a linked list of 16-byte subheaders, each followed by
// the sound's audio) and `v1_decoder.go`, `v2_decoder.go` (what a decoder
// refuses). The same layout holds for both versions.
//
// A character's `.snd` can weigh over 100 MB, and the `character` library
// decodes every sound of a file it is given, into JSON: far too much to do when
// a character opens. So the list is made here, from the table and the header of
// each sound's WAVE data, and a sound is decoded by snd's own WASM build only
// when it is played (`sound-decoder.ts`, on a file of that one sound).
// Shortcut: the checks of `inspectSound` copy snd's decoder by hand; the decoder
// itself has the last word, when the sound is played.

const SIGNATURE = "ElecbyteSnd\0";
const HEADER_SIZE = 24;
const SUBHEADER_SIZE = 16;
const VERSION_BYTE_OFFSET = 12;
const EXTERNAL_AUDIO_EXTENSIONS = [".wav", ".ogg", ".mp3", ".flac"];

export interface SndEntry {
  group: number;
  sample: number;
  /** Where the sound's audio starts in the file. */
  offset: number;
  /** The audio's length in bytes. */
  length: number;
}

export type SndTable =
  | { ok: true; version: 1 | 2; entries: SndEntry[] }
  | { ok: false; error: string };

export interface SoundFormat {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  /** Sample frames: the sound lasts `frames / sampleRate` seconds. */
  frames: number;
}

export type SoundInspection =
  | { ok: true; format: SoundFormat }
  | { ok: false; error: string };

function readU32(bytes: Uint8Array, at: number): number {
  return (
    ((bytes[at] ?? 0) |
      ((bytes[at + 1] ?? 0) << 8) |
      ((bytes[at + 2] ?? 0) << 16) |
      ((bytes[at + 3] ?? 0) << 24)) >>>
    0
  );
}

function readI32(bytes: Uint8Array, at: number): number {
  return readU32(bytes, at) | 0;
}

function readU16(bytes: Uint8Array, at: number): number {
  return (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8);
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let text = "";
  for (let index = start; index < start + length; index += 1) {
    text += String.fromCharCode(bytes[index] ?? 0);
  }
  return text;
}

/** The sounds a `.snd` declares, by walking the file's table: nothing of the audio is read. */
export function parseSndTable(bytes: Uint8Array): SndTable {
  if (bytes.length < HEADER_SIZE) {
    return {
      ok: false,
      error: `reading header: the file is too short to be a .snd file (${bytes.length} bytes)`,
    };
  }
  const signature = ascii(bytes, 0, SIGNATURE.length);
  if (signature !== SIGNATURE) {
    return {
      ok: false,
      error: `not a .snd file: unexpected signature ${JSON.stringify(signature.replace(/\0/g, ""))}`,
    };
  }
  // header[12] is 2 only for a v2 file (snd's `detectVersion`).
  const version = bytes[VERSION_BYTE_OFFSET] === 2 ? 2 : 1;
  const count = readI32(bytes, 16);
  if (count < 0) {
    return { ok: false, error: "the header declares a negative sound count" };
  }

  const entries: SndEntry[] = [];
  const seen = new Set<number>();
  let next = readU32(bytes, 20);
  for (let index = 0; index < count; index += 1) {
    if (next === 0) {
      return {
        ok: false,
        error: `sound table ended after ${index} of ${count} declared sounds`,
      };
    }
    if (seen.has(next)) {
      return {
        ok: false,
        error: `sound table has a cycle: next pointer revisits offset ${next}`,
      };
    }
    seen.add(next);
    if (next + SUBHEADER_SIZE > bytes.length) {
      return {
        ok: false,
        error: `reading sound subheader ${index}: the file is truncated`,
      };
    }
    entries.push({
      group: readI32(bytes, next + 8),
      sample: readI32(bytes, next + 12),
      offset: next + SUBHEADER_SIZE,
      length: readU32(bytes, next + 4),
    });
    next = readU32(bytes, next);
  }
  return { ok: true, version, entries };
}

/** The path a v2 payload names when it is an external file reference rather than audio (snd's `externalFileReferencePath`). */
function externalPath(blob: Uint8Array): string | null {
  let end = blob.length;
  if (end > 0 && blob[end - 1] === 0) end -= 1;
  if (end === 0) return null;
  for (let index = 0; index < end; index += 1) {
    const char = blob[index] ?? 0;
    if (char < 0x20 || char > 0x7e) return null;
  }
  const path = ascii(blob, 0, end);
  const dot = path.lastIndexOf(".");
  if (dot < 0) return null;
  const extension = path.slice(dot).toLowerCase();
  return EXTERNAL_AUDIO_EXTENSIONS.includes(extension) ? path : null;
}

function isRiffWave(blob: Uint8Array): boolean {
  return (
    blob.length >= 12 &&
    ascii(blob, 0, 4) === "RIFF" &&
    ascii(blob, 8, 4) === "WAVE"
  );
}

/** What snd's `decodeWAVPCM` checks of a WAVE blob, read from the chunk headers and the `fmt ` chunk only. */
function inspectWave(blob: Uint8Array): SoundInspection {
  if (!isRiffWave(blob)) {
    return { ok: false, error: "audio data is not a valid RIFF/WAVE blob" };
  }
  let fmtAt = -1;
  let fmtSize = 0;
  let dataSize = -1;
  let position = 12;
  while (position + 8 <= blob.length) {
    const id = ascii(blob, position, 4);
    const size = readU32(blob, position + 4);
    position += 8;
    if (position + size > blob.length) {
      return { ok: false, error: `truncated ${JSON.stringify(id)} chunk` };
    }
    if (id === "fmt ") {
      fmtAt = position;
      fmtSize = size;
    } else if (id === "data") {
      dataSize = size;
    }
    position += size;
    if (size % 2 === 1) position += 1;
  }

  if (fmtAt < 0) return { ok: false, error: "missing fmt chunk" };
  if (fmtSize < 16) {
    return { ok: false, error: `fmt chunk too short (${fmtSize} bytes)` };
  }
  if (dataSize < 0) return { ok: false, error: "missing data chunk" };

  const formatTag = readU16(blob, fmtAt);
  const channels = readU16(blob, fmtAt + 2);
  const sampleRate = readU32(blob, fmtAt + 4);
  const bitsPerSample = readU16(blob, fmtAt + 14);
  if (formatTag !== 1) {
    return {
      ok: false,
      error: `unsupported WAVE format tag ${formatTag} (only PCM is supported)`,
    };
  }
  if (channels <= 0) {
    return { ok: false, error: `invalid channel count ${channels}` };
  }
  if (bitsPerSample !== 8 && bitsPerSample !== 16) {
    return {
      ok: false,
      error: `unsupported bit depth ${bitsPerSample} (only 8-bit and 16-bit PCM are supported)`,
    };
  }
  if (bitsPerSample === 16 && dataSize % 2 !== 0) {
    return {
      ok: false,
      error: `truncated 16-bit sample data (${dataSize} bytes, not a multiple of 2)`,
    };
  }
  const frames = Math.floor(dataSize / (channels * (bitsPerSample / 8)));
  return { ok: true, format: { sampleRate, channels, bitsPerSample, frames } };
}

/** The format and length of a sound, or why snd's decoder would refuse it; only its header is read. */
export function inspectSound(
  bytes: Uint8Array,
  entry: SndEntry,
  version: 1 | 2,
): SoundInspection {
  if (entry.offset + entry.length > bytes.length) {
    return {
      ok: false,
      error: `reading ${entry.length} bytes of audio data: unexpected end of file`,
    };
  }
  const blob = bytes.subarray(entry.offset, entry.offset + entry.length);
  if (version === 2 && !isRiffWave(blob)) {
    const path = externalPath(blob);
    if (path !== null) {
      return {
        ok: false,
        error: `external file ${JSON.stringify(path)}: entry references an external file but no external file opener was provided`,
      };
    }
  }
  return inspectWave(blob);
}

/**
 * A `.snd` holding only `entry`, with the version bytes of `bytes`: what
 * snd's decoder is given, so that a click copies one sound and not a whole file.
 */
export function oneSoundFile(bytes: Uint8Array, entry: SndEntry): Uint8Array {
  const file = new Uint8Array(HEADER_SIZE + SUBHEADER_SIZE + entry.length);
  file.set(bytes.subarray(0, VERSION_BYTE_OFFSET + 4), 0);
  const view = new DataView(file.buffer);
  view.setUint32(16, 1, true);
  view.setUint32(20, HEADER_SIZE, true);
  view.setUint32(HEADER_SIZE, 0, true);
  view.setUint32(HEADER_SIZE + 4, entry.length, true);
  view.setInt32(HEADER_SIZE + 8, entry.group, true);
  view.setInt32(HEADER_SIZE + 12, entry.sample, true);
  file.set(
    bytes.subarray(entry.offset, entry.offset + entry.length),
    HEADER_SIZE + SUBHEADER_SIZE,
  );
  return file;
}
