// Bridge to the `character` WASM module: loads `wasm_exec.js`, instantiates
// `character.wasm`, and exposes a typed wrapper around the global
// `OpenKakutouCharacter.load` call. See
// .vibe/decisions/002-wasm-bridge-loading-and-result-shape.md for the
// loading strategy (injectable fetch, `Function`-executed `wasm_exec.js`,
// unawaited `go.run`) and result-shape rationale.
import { mergeStateDefs } from "./merge-states.ts";
import type { CharacterData, CharacterResult } from "./types.ts";

const DEFAULT_WASM_EXEC_URL = "./wasm/wasm_exec.js";
const DEFAULT_WASM_BINARY_URL = "./wasm/character.wasm";

/** The `Go` runtime instance `wasm_exec.js` (via `new globalThis.Go()`) produces. */
interface GoRuntime {
  importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

/** The `{character, error}` shape returned synchronously by `OpenKakutouCharacter.load`. */
interface RawLoadResult {
  character: string | null;
  error: string | null;
}

/** The `{pixels, width, height, error}` shape returned per request by `OpenKakutouCharacter.resolveSprites`. */
interface RawSpriteResult {
  pixels: Uint8Array | null;
  width: number;
  height: number;
  error: string | null;
}

interface OpenKakutouCharacterGlobal {
  load(
    defBytes: Uint8Array,
    airBytes: Uint8Array,
    sffBytes: Uint8Array,
    cnsBytes: Uint8Array,
    sndBytes: Uint8Array | null,
    cmdBytes: Uint8Array | null,
    stateFiles: Record<string, Uint8Array> | null,
    movelistFiles: null,
    options: { controllers: boolean } | null,
  ): RawLoadResult;
  resolveSprites(
    sffBytes: Uint8Array,
    requests: readonly (readonly [number, number])[],
    overrideBytes: Uint8Array | null,
  ): RawSpriteResult[];
  stateSpans(bytes: Uint8Array): {
    spans: StateSpan[] | null;
    error: string | null;
  };
  actionSpans(bytes: Uint8Array): {
    spans: ActionSpan[] | null;
    error: string | null;
  };
}

/** Where a block of a `.cns` or `.cmd` stands: lines are 1-based, `endLine` inclusive (the library's `cns.Span`). */
export interface StateSpan {
  kind: "preamble" | "state" | "other";
  number: number;
  index: number;
  headerLine: number;
  startLine: number;
  endLine: number;
  /** The lines of each `[State ...]` of a state (v0.41). */
  controllers?: {
    index: number;
    headerLine: number;
    startLine: number;
    endLine: number;
  }[];
  /** The kind of a block of a `.cmd` that is not a state, such as `command`. */
  section?: string;
}

/** Where an action of an `.air` stands: lines are 1-based, `endLine` inclusive. */
export interface ActionSpan {
  number: number;
  index: number;
  headerLine: number;
  startLine: number;
  endLine: number;
  defaults: { kind: string; line: number }[];
  /** The frames the action reads in its own text; an action that copies another has none. */
  frames: {
    index: number;
    line: number;
    startLine: number;
    clsn: { kind: string; line: number }[];
  }[];
}

export type ActionSpansResult =
  | { ok: true; spans: ActionSpan[] }
  | { ok: false; error: string };

/** The lines each action of an `.air` stands on, and its frames, as the library counts them. */
export async function actionSpans(
  bytes: Uint8Array,
  options: WasmBridgeOptions = {},
): Promise<ActionSpansResult> {
  await ensureGoRuntimeReady(options);
  const raw = getOpenKakutouCharacter().actionSpans(bytes);
  if (raw.error !== null || raw.spans === null) {
    return {
      ok: false,
      error: raw.error ?? "OpenKakutouCharacter.actionSpans returned nothing",
    };
  }
  return { ok: true, spans: raw.spans };
}

export type StateSpansResult =
  | { ok: true; spans: StateSpan[] }
  | { ok: false; error: string };

/** The lines each state of a `.cns` or `.cmd` file stands on, as the library counts them. */
export async function stateSpans(
  bytes: Uint8Array,
  options: WasmBridgeOptions = {},
): Promise<StateSpansResult> {
  await ensureGoRuntimeReady(options);
  const raw = getOpenKakutouCharacter().stateSpans(bytes);
  if (raw.error !== null || raw.spans === null) {
    return {
      ok: false,
      error: raw.error ?? "OpenKakutouCharacter.stateSpans returned nothing",
    };
  }
  return { ok: true, spans: raw.spans };
}

export interface WasmBridgeOptions {
  /** Fetches `wasm_exec.js`'s source text. Defaults to `fetch(DEFAULT_WASM_EXEC_URL)`. */
  fetchWasmExecSource?: () => Promise<string>;
  /** Fetches `character.wasm`'s raw bytes. Defaults to `fetch(DEFAULT_WASM_BINARY_URL)`. */
  fetchWasmBytes?: () => Promise<Uint8Array>;
}

async function defaultFetchWasmExecSource(): Promise<string> {
  const response = await fetch(DEFAULT_WASM_EXEC_URL);
  if (!response.ok) {
    throw new Error(
      `failed to fetch ${DEFAULT_WASM_EXEC_URL}: ${response.status} ${response.statusText}`,
    );
  }
  return response.text();
}

async function defaultFetchWasmBytes(): Promise<Uint8Array> {
  const response = await fetch(DEFAULT_WASM_BINARY_URL);
  if (!response.ok) {
    throw new Error(
      `failed to fetch ${DEFAULT_WASM_BINARY_URL}: ${response.status} ${response.statusText}`,
    );
  }
  return new Uint8Array(await response.arrayBuffer());
}

function getGoConstructor(): new () => GoRuntime {
  return (globalThis as unknown as { Go: new () => GoRuntime }).Go;
}

function getOpenKakutouCharacter(): OpenKakutouCharacterGlobal {
  return (
    globalThis as unknown as {
      OpenKakutouCharacter: OpenKakutouCharacterGlobal;
    }
  ).OpenKakutouCharacter;
}

// Memoized across calls so repeated loadCharacter() calls don't re-fetch or
// re-instantiate the module. Reset between tests via resetWasmBridgeForTests.
let readyPromise: Promise<void> | null = null;

async function instantiateGoRuntime(options: WasmBridgeOptions): Promise<void> {
  const fetchWasmExecSource =
    options.fetchWasmExecSource ?? defaultFetchWasmExecSource;
  const fetchWasmBytes = options.fetchWasmBytes ?? defaultFetchWasmBytes;

  // Both are fetched at once: the 6 MB binary does not wait for the 17 KB glue.
  const [wasmExecSource, wasmBytes] = await Promise.all([
    fetchWasmExecSource(),
    fetchWasmBytes(),
  ]);
  // wasm_exec.js assigns `globalThis.Go = class {...}` itself — it never
  // relies on <script>/module top-level scoping — so executing its source
  // as a function body works identically in a real browser and under
  // jsdom/Node, without needing a DOM <script> element or a servable module
  // URL. See the ADR referenced above.
  new Function(wasmExecSource)();

  const go = new (getGoConstructor())();
  const { instance } = await WebAssembly.instantiate(
    wasmBytes as BufferSource,
    go.importObject,
  );

  // Not awaited: Go's main() registers OpenKakutouCharacter synchronously
  // before blocking forever in select{} — awaiting go.run would hang since
  // main() never returns. See the ADR.
  go.run(instance);
}

function ensureGoRuntimeReady(options: WasmBridgeOptions): Promise<void> {
  if (!readyPromise) {
    readyPromise = instantiateGoRuntime(options).catch((err: unknown) => {
      // Allow a later call to retry instantiation instead of being stuck
      // with a permanently rejected memoized promise.
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

/**
 * Starts loading the module without waiting for it, so that it is ready by the
 * time a folder is chosen. A failure is left to the first real call, which
 * tries again and reports it.
 */
export function warmUpWasm(options: WasmBridgeOptions = {}): void {
  ensureGoRuntimeReady(options).catch(() => undefined);
}

/** Resets the memoized WASM instantiation. Test-only. */
export function resetWasmBridgeForTests(): void {
  readyPromise = null;
}

/**
 * Loads a character, without the controllers of its states (see
 * `loadControllers`), from raw `.def`/`.air`/`.sff`/`.cns` file bytes, and its
 * `.cmd` when it has one (`null` for none), and the state files its `.def`
 * names (by `.def` entry; `null` for none), via the
 * `character` WASM module, returning a typed result instead of throwing on
 * malformed/missing input.
 */
export async function loadCharacter(
  defBytes: Uint8Array,
  airBytes: Uint8Array,
  sffBytes: Uint8Array,
  cnsBytes: Uint8Array,
  cmdBytes: Uint8Array | null,
  stateFiles: Record<string, Uint8Array> | null,
  options: WasmBridgeOptions = {},
): Promise<CharacterResult> {
  await ensureGoRuntimeReady(options);

  const inputs: LoadInputs = {
    defBytes,
    airBytes,
    sffBytes,
    cnsBytes,
    cmdBytes,
    stateFiles,
  };
  const parsed = readCharacter(inputs, { controllers: false });
  if (!parsed.ok) return parsed;
  loadInputs.set(parsed.character, inputs);
  return parsed;
}

/** What `load` was given, kept to read the controllers later (the arrays are the caller's own, not copied). */
interface LoadInputs {
  defBytes: Uint8Array;
  airBytes: Uint8Array;
  sffBytes: Uint8Array;
  cnsBytes: Uint8Array;
  cmdBytes: Uint8Array | null;
  stateFiles: Record<string, Uint8Array> | null;
}

const loadInputs = new WeakMap<CharacterData, LoadInputs>();
const controllerReads = new WeakMap<
  CharacterData,
  Promise<ControllersResult>
>();

function readCharacter(
  inputs: LoadInputs,
  loadOptions: { controllers: boolean },
): CharacterResult {
  const raw = getOpenKakutouCharacter().load(
    inputs.defBytes,
    inputs.airBytes,
    inputs.sffBytes,
    inputs.cnsBytes,
    null,
    inputs.cmdBytes,
    inputs.stateFiles,
    null,
    loadOptions,
  );

  if (raw.error !== null) {
    return { ok: false, error: raw.error };
  }
  if (raw.character === null) {
    return {
      ok: false,
      error:
        "OpenKakutouCharacter.load returned neither a character nor an error",
    };
  }

  const character = JSON.parse(raw.character) as CharacterData;
  // From here `stateDefs` is every state of every state file read.
  character.stateDefs = mergeStateDefs(character);
  return { ok: true, character };
}

/** Whether the controllers of this character's states are still to be read: it was loaded without them and nobody has asked for them yet. */
export function controllersPending(character: CharacterData): boolean {
  return loadInputs.has(character) && !controllerReads.has(character);
}

export type ControllersResult = { ok: true } | { ok: false; error: string };

/**
 * Reads the controllers of every state, which `loadCharacter` leaves out (the
 * JSON of a character is a quarter of its size without them, and most
 * sections never read them). They are set on the character itself, once: a
 * second call, or a call while the first is running, gets the same answer.
 * A character the library has to read again from its files (a full `load`)
 * is the price of the first call; `loadState` reads one state only, but
 * parses its whole file for it (200 ms for Dizzy's, per state).
 */
export function loadControllers(
  character: CharacterData,
  options: WasmBridgeOptions = {},
): Promise<ControllersResult> {
  const known = controllerReads.get(character);
  if (known !== undefined) return known;
  const inputs = loadInputs.get(character);
  if (inputs === undefined) {
    // Not made here: it holds what it holds, there is nothing to read.
    return Promise.resolve({ ok: true });
  }
  const reading = (async (): Promise<ControllersResult> => {
    await ensureGoRuntimeReady(options);
    const full = readCharacter(inputs, { controllers: true });
    if (!full.ok) return full;
    character.stateDefs = full.character.stateDefs;
    character.states = full.character.states;
    character.commands = full.character.commands;
    return { ok: true };
  })();
  controllerReads.set(character, reading);
  return reading;
}

/** One decoded sprite's pixels, or a descriptive error instead of throwing. */
export type SpritePixelResult =
  | { ok: true; pixels: Uint8Array; width: number; height: number }
  | { ok: false; error: string };

/**
 * Decodes one or more sprites' actual on-screen pixels from raw `.sff` file
 * bytes via the `character` WASM module — unlike `loadCharacter`, whose
 * JSON contract only ever carries sprite *metadata* (dimensions, axis,
 * palette index), never pixel data. `sffBytes` is transferred once for the
 * whole batch, so resolving many sprites from the same sheet (e.g. every
 * sprite a user browses to) doesn't re-transfer the file per sprite.
 *
 * `requests` is a list of `[group, image]` pairs, resolved in order — the
 * returned array has exactly one result per request, in the same order.
 * `overridePaletteBytes` is `null` to use each sprite's own palette, or an
 * external `.act` palette file's bytes to recolor every sprite in the batch
 * with it instead.
 */
export async function resolveSpritePixels(
  sffBytes: Uint8Array,
  requests: readonly (readonly [number, number])[],
  overridePaletteBytes: Uint8Array | null,
  options: WasmBridgeOptions = {},
): Promise<SpritePixelResult[]> {
  await ensureGoRuntimeReady(options);

  let batch = openBatches.find(
    (open) =>
      open.sffBytes === sffBytes && open.override === overridePaletteBytes,
  );
  if (batch === undefined) {
    batch = {
      sffBytes,
      override: overridePaletteBytes,
      requests: [],
      waiting: [],
    };
    openBatches.push(batch);
    const created = batch;
    queueMicrotask(() => sendBatch(created));
  }
  const first = batch.requests.length;
  batch.requests.push(...requests);
  return new Promise((resolve, reject) => {
    batch.waiting.push({ first, count: requests.length, resolve, reject });
  });
}

/**
 * The calls of one tick that name the same sheet and the same palette: the
 * module copies the whole `.sff` into its memory on every call (15 ms for
 * Dizzy's 29 MB, 60 ms at a CPU four times slower), so they are sent as one.
 */
interface SpriteBatch {
  sffBytes: Uint8Array;
  override: Uint8Array | null;
  requests: (readonly [number, number])[];
  waiting: {
    first: number;
    count: number;
    resolve: (results: SpritePixelResult[]) => void;
    reject: (reason: unknown) => void;
  }[];
}

const openBatches: SpriteBatch[] = [];

function sendBatch(batch: SpriteBatch): void {
  openBatches.splice(openBatches.indexOf(batch), 1);
  let raw: RawSpriteResult[];
  try {
    raw = getOpenKakutouCharacter().resolveSprites(
      batch.sffBytes,
      batch.requests,
      batch.override,
    );
  } catch (error) {
    for (const caller of batch.waiting) caller.reject(error);
    return;
  }
  const results = raw.map((entry): SpritePixelResult => {
    if (entry.error !== null || entry.pixels === null) {
      return {
        ok: false,
        error:
          entry.error ??
          "OpenKakutouCharacter.resolveSprites returned neither pixels nor an error",
      };
    }
    return {
      ok: true,
      pixels: entry.pixels,
      width: entry.width,
      height: entry.height,
    };
  });
  for (const caller of batch.waiting) {
    caller.resolve(results.slice(caller.first, caller.first + caller.count));
  }
}
