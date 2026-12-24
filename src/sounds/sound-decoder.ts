// Decodes one sound of a `.snd` through snd's own WASM build, the module
// character-editor's sound browser uses (`openkakutou/snd`, pinned in the
// workflow). It is a separate Go runtime from `character`'s, with its own
// `wasm_exec.js` (each release ships the one matching its Go version): loaded
// the way `wasm/bridge.ts` loads `character`'s (injectable fetches, the glue
// source run as a function body, `go.run` left unawaited). Read only: of the
// module's `decode`, `addSound`, `replaceSound` and `removeSound`, only `decode`.
import { type SndEntry, oneSoundFile } from "./snd-file.ts";

const DEFAULT_WASM_EXEC_URL = "./wasm/snd/wasm_exec.js";
const DEFAULT_WASM_BINARY_URL = "./wasm/snd/snd.wasm";
/** A stalled request must fail rather than leave a sound waiting forever. */
const FETCH_TIMEOUT_MS = 30_000;

interface GoRuntime {
  importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

interface RawDecodeResult {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  pcm: Int16Array | null;
  error: string | null;
}

interface OpenKakutouSndGlobal {
  decode(sndBytes: Uint8Array, group: number, sample: number): RawDecodeResult;
}

export interface SoundDecoderOptions {
  /** Fetches the `snd` release's `wasm_exec.js` source text. */
  fetchWasmExecSource?: () => Promise<string>;
  /** Fetches `snd.wasm`'s raw bytes. */
  fetchWasmBytes?: () => Promise<Uint8Array>;
}

export type DecodedSound =
  | {
      ok: true;
      sampleRate: number;
      channels: number;
      bitsPerSample: number;
      /** Interleaved signed 16-bit samples. */
      pcm: Int16Array;
    }
  | { ok: false; error: string };

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(
      `failed to fetch ${url}: ${response.status} ${response.statusText}`,
    );
  }
  return response.text();
}

async function fetchBytes(url: string): Promise<Uint8Array> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(
      `failed to fetch ${url}: ${response.status} ${response.statusText}`,
    );
  }
  return new Uint8Array(await response.arrayBuffer());
}

/** What snd says of a sound without its "snd: sound (group 5, sample 2): " lead: the list already says which sound. */
function reasonOf(message: string): string {
  return message.replace(
    /^snd: (?:sound \(group -?\d+, sample -?\d+\): )?/,
    "",
  );
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function moduleGlobal(): OpenKakutouSndGlobal | undefined {
  return (globalThis as unknown as { OpenKakutouSnd?: OpenKakutouSndGlobal })
    .OpenKakutouSnd;
}

/** Why the Go runtime stopped, when it did: otherwise a missing global would be the only symptom. */
let runtimeFailure: string | null = null;

// Memoized: one instantiation per page, a failed attempt forgotten so that the
// next call retries.
let readyPromise: Promise<void> | null = null;

async function instantiate(options: SoundDecoderOptions): Promise<void> {
  const wasmExecSource = await (
    options.fetchWasmExecSource ?? (() => fetchText(DEFAULT_WASM_EXEC_URL))
  )();
  // Run right before `new Go()` so that this runtime is the one matching
  // snd.wasm, although `character`'s own glue also defines `globalThis.Go`.
  new Function(wasmExecSource)();
  const Go = (globalThis as unknown as { Go: new () => GoRuntime }).Go;
  const go = new Go();
  const wasmBytes = await (
    options.fetchWasmBytes ?? (() => fetchBytes(DEFAULT_WASM_BINARY_URL))
  )();
  const { instance } = await WebAssembly.instantiate(
    wasmBytes as BufferSource,
    go.importObject,
  );
  runtimeFailure = null;
  go.run(instance).catch((err: unknown) => {
    runtimeFailure = messageOf(err);
  });
}

function ensureReady(options: SoundDecoderOptions): Promise<void> {
  if (!readyPromise) {
    readyPromise = instantiate(options).catch((err: unknown) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

/**
 * Loads the module ahead of the first click, once a character's sounds are
 * listed, so that the first sound does not wait for 3 MB of WASM. A failure is
 * left for the first decode to report.
 */
export function warmUpSoundDecoder(options: SoundDecoderOptions = {}): void {
  ensureReady(options).catch(() => undefined);
}

/** Forgets the memoized WASM instantiation. Test-only. */
export function resetSoundDecoderForTests(): void {
  readyPromise = null;
}

/**
 * Decodes the sound `entry` of the `.snd` `bytes`: snd is given a file of that
 * one sound (`oneSoundFile`), so a click copies a sound and not a file of
 * 100 MB. A refusal of the module is a result, not an exception.
 */
export async function decodeSound(
  bytes: Uint8Array,
  entry: SndEntry,
  options: SoundDecoderOptions = {},
): Promise<DecodedSound> {
  try {
    await ensureReady(options);
  } catch (err) {
    return { ok: false, error: messageOf(err) };
  }
  const module = moduleGlobal();
  if (module === undefined) {
    const detail = runtimeFailure === null ? "" : ` (${runtimeFailure})`;
    return {
      ok: false,
      error: `the snd module did not register OpenKakutouSnd${detail}`,
    };
  }
  try {
    const raw = module.decode(
      oneSoundFile(bytes, entry),
      entry.group,
      entry.sample,
    );
    if (raw.error !== null || raw.pcm === null) {
      return {
        ok: false,
        error: reasonOf(raw.error ?? "snd returned no audio"),
      };
    }
    return {
      ok: true,
      sampleRate: raw.sampleRate,
      channels: raw.channels,
      bitsPerSample: raw.bitsPerSample,
      pcm: raw.pcm,
    };
  } catch (err) {
    return { ok: false, error: messageOf(err) };
  }
}
