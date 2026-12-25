// Bridge to the `character` WASM module: typed wrappers around the functions of
// its `OpenKakutouCharacter` global, which answer a typed result instead of
// throwing. How the module is loaded and called is `character-module.ts`'s.
import {
  type ActionSpan,
  type CharacterModule,
  type ModuleSource,
  type RawSpriteResult,
  type StateSpan,
  createInThreadModule,
  sourceBesidePage,
} from "./character-module.ts";
import { mergeStateDefs } from "./merge-states.ts";
import type { CharacterData } from "./types.ts";
import { createWorkerModule } from "./worker-module.ts";

export type { ActionSpan, StateSpan } from "./character-module.ts";

export type WasmBridgeOptions = Partial<ModuleSource>;

// One module for the page: a second call finds the one the first made. Made
// again when it was lost (a file that could not be fetched).
let currentModule: CharacterModule | null = null;

function characterModule(options: WasmBridgeOptions): CharacterModule {
  if (currentModule !== null) return currentModule;
  const made = createModule(options, () => {
    if (currentModule === made) currentModule = null;
  });
  currentModule = made;
  return made;
}

/** In a worker, so that the page answers while a character is read; in this thread where there is no `Worker` (jsdom). */
function createModule(
  options: WasmBridgeOptions,
  onLost: () => void,
): CharacterModule {
  if (typeof Worker === "undefined") {
    const source = { ...sourceBesidePage(document.baseURI), ...options };
    return createInThreadModule(source, onLost);
  }
  const worker = new Worker(new URL("./character-worker.ts", import.meta.url), {
    type: "module",
  });
  return createWorkerModule(worker, onLost);
}

/**
 * Starts loading the module without waiting for it, so that it is ready by the
 * time a folder is chosen. A failure is left to the first real call, which
 * tries again and reports it.
 */
export function warmUpWasm(options: WasmBridgeOptions = {}): void {
  characterModule(options);
}

/** Forgets the module. Test-only. */
export function resetWasmBridgeForTests(): void {
  currentModule = null;
}

export type ActionSpansResult =
  | { ok: true; spans: ActionSpan[] }
  | { ok: false; error: string };

/** The lines each action of an `.air` stands on, and its frames, as the library counts them. */
export async function actionSpans(
  bytes: Uint8Array,
  options: WasmBridgeOptions = {},
): Promise<ActionSpansResult> {
  const raw = await characterModule(options).call("actionSpans", [bytes]);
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
  const raw = await characterModule(options).call("stateSpans", [bytes]);
  if (raw.error !== null || raw.spans === null) {
    return {
      ok: false,
      error: raw.error ?? "OpenKakutouCharacter.stateSpans returned nothing",
    };
  }
  return { ok: true, spans: raw.spans };
}

/**
 * A sprite sheet kept in the module's memory, by a number of this page's own:
 * the module's handles start again at 1 when it is made again. It stays there
 * until `closeSheet`, so whoever shows a character closes its sheet when it
 * shows another.
 */
export type SpriteSheet = number;

let lastSheet: SpriteSheet = 0;
const openSheets = new Map<
  SpriteSheet,
  { module: CharacterModule; handle: number }
>();

export type LoadedCharacter =
  | { ok: true; character: CharacterData; sheet: SpriteSheet }
  | { ok: false; error: string };

/**
 * Loads a character, without the controllers of its states (see
 * `loadControllers`), from raw `.def`/`.air`/`.sff`/`.cns` file bytes, and its
 * `.cmd` when it has one (`null` for none), and the state files its `.def`
 * names (by `.def` entry; `null` for none), via the
 * `character` WASM module, returning a typed result instead of throwing on
 * malformed/missing input. `sffBytes` is given up to the module, not to be read
 * again; the sheet comes back open, or closed already when the load failed.
 */
export async function loadCharacter(
  defBytes: Uint8Array,
  airBytes: Uint8Array,
  sffBytes: Uint8Array,
  cnsBytes: Uint8Array,
  cmdBytes: Uint8Array | null,
  stateFiles: Record<string, Uint8Array> | null,
  options: WasmBridgeOptions = {},
): Promise<LoadedCharacter> {
  try {
    return await openAndLoad(
      { defBytes, cnsBytes, cmdBytes, stateFiles },
      airBytes,
      sffBytes,
      characterModule(options),
    );
  } catch (reason) {
    // The module could not be loaded, or its worker stopped.
    return { ok: false, error: messageOf(reason) };
  }
}

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

async function openAndLoad(
  sources: StateSources,
  airBytes: Uint8Array,
  sffBytes: Uint8Array,
  module: CharacterModule,
): Promise<LoadedCharacter> {
  const opened = await module.call(
    "openSff",
    [sffBytes],
    [sffBytes.buffer as ArrayBuffer],
  );
  if (opened.sheet === null) {
    return {
      ok: false,
      error: opened.error ?? "OpenKakutouCharacter.openSff returned nothing",
    };
  }
  lastSheet += 1;
  const sheet = lastSheet;
  openSheets.set(sheet, { module, handle: opened.sheet });
  const raw = await module.call("load", [
    sources.defBytes,
    airBytes,
    opened.sheet,
    sources.cnsBytes,
    null,
    sources.cmdBytes,
    sources.stateFiles,
    null,
    { controllers: false },
  ]);
  if (raw.error !== null || raw.character === null) {
    closeSheet(sheet);
    return {
      ok: false,
      error:
        raw.error ??
        "OpenKakutouCharacter.load returned neither a character nor an error",
    };
  }

  const character = JSON.parse(raw.character) as CharacterData;
  // From here `stateDefs` is every state of every state file read.
  character.stateDefs = mergeStateDefs(character);
  stateSources.set(character, sources);
  return { ok: true, character, sheet };
}

/** Lets the module free a sheet: a sprite of it asked from now on is an error. */
export function closeSheet(sheet: SpriteSheet): void {
  const open = openSheets.get(sheet);
  if (open === undefined) return;
  openSheets.delete(sheet);
  open.module
    .call("closeSff", [open.handle])
    // A module that is gone holds no sheet.
    .catch(() => undefined);
}

/** The files the states were read from, kept to read their controllers later (the arrays are the caller's own, not copied). */
interface StateSources {
  defBytes: Uint8Array;
  cnsBytes: Uint8Array;
  cmdBytes: Uint8Array | null;
  stateFiles: Record<string, Uint8Array> | null;
}

const stateSources = new WeakMap<CharacterData, StateSources>();
const controllerReads = new WeakMap<
  CharacterData,
  Promise<ControllersResult>
>();

/** Whether the controllers of this character's states are still to be read: it was loaded without them and nobody has asked for them yet. */
export function controllersPending(character: CharacterData): boolean {
  return stateSources.has(character) && !controllerReads.has(character);
}

export type ControllersResult = { ok: true } | { ok: false; error: string };

/**
 * Reads the controllers of every state, which `loadCharacter` leaves out (the
 * JSON of a character is a quarter of its size without them, and most
 * sections never read them). They are set on the character itself, once: a
 * second call, or a call while the first is running, gets the same answer. The
 * library reads the state files again and nothing else, and gives each trigger
 * line once (its `light` shape: this app saves nothing).
 */
export function loadControllers(
  character: CharacterData,
  options: WasmBridgeOptions = {},
): Promise<ControllersResult> {
  const known = controllerReads.get(character);
  if (known !== undefined) return known;
  const sources = stateSources.get(character);
  if (sources === undefined) {
    // Not made here: it holds what it holds, there is nothing to read.
    return Promise.resolve({ ok: true });
  }
  const reading = readControllers(character, sources, options).catch(
    (reason: unknown): ControllersResult => {
      // Not the files' fault: the next section that needs them asks again.
      controllerReads.delete(character);
      return { ok: false, error: messageOf(reason) };
    },
  );
  controllerReads.set(character, reading);
  return reading;
}

async function readControllers(
  character: CharacterData,
  sources: StateSources,
  options: WasmBridgeOptions,
): Promise<ControllersResult> {
  const raw = await characterModule(options).call("loadStates", [
    sources.defBytes,
    sources.cnsBytes,
    sources.cmdBytes,
    sources.stateFiles,
    { light: true },
  ]);
  if (raw.error !== null || raw.states === null) {
    return {
      ok: false,
      error:
        raw.error ??
        "OpenKakutouCharacter.loadStates returned neither states nor an error",
    };
  }
  const read = JSON.parse(raw.states) as Pick<
    CharacterData,
    "stateDefs" | "states" | "commands"
  >;
  character.states = read.states;
  character.commands = read.commands;
  character.stateDefs = mergeStateDefs(read);
  return { ok: true };
}

/** One decoded sprite's pixels, or a descriptive error instead of throwing. */
export type SpritePixelResult =
  | { ok: true; pixels: Uint8Array; width: number; height: number }
  | { ok: false; error: string };

/**
 * Decodes one or more sprites' actual on-screen pixels from an open sheet via
 * the `character` WASM module — unlike `loadCharacter`, whose
 * JSON contract only ever carries sprite *metadata* (dimensions, axis,
 * palette index), never pixel data.
 *
 * `requests` is a list of `[group, image]` pairs, resolved in order — the
 * returned array has exactly one result per request, in the same order.
 * `overridePaletteBytes` is `null` to use each sprite's own palette, or an
 * external `.act` palette file's bytes to recolor every sprite in the batch
 * with it instead.
 */
export async function resolveSpritePixels(
  sheet: SpriteSheet,
  requests: readonly (readonly [number, number])[],
  overridePaletteBytes: Uint8Array | null,
): Promise<SpritePixelResult[]> {
  let batch = openBatches.find(
    (open) => open.sheet === sheet && open.override === overridePaletteBytes,
  );
  if (batch === undefined) {
    batch = {
      sheet,
      override: overridePaletteBytes,
      requests: [],
      waiting: [],
    };
    openBatches.push(batch);
    const created = batch;
    queueMicrotask(() => void sendBatch(created));
  }
  const first = batch.requests.length;
  batch.requests.push(...requests);
  return new Promise((resolve, reject) => {
    batch.waiting.push({ first, count: requests.length, resolve, reject });
  });
}

/**
 * The calls of one tick that name the same sheet and the same palette (a frame
 * and its onion skin) are sent as one.
 */
interface SpriteBatch {
  sheet: SpriteSheet;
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

async function sendBatch(batch: SpriteBatch): Promise<void> {
  openBatches.splice(openBatches.indexOf(batch), 1);
  const open = openSheets.get(batch.sheet);
  if (open === undefined) {
    const closed = { ok: false, error: "the sprite sheet is closed" } as const;
    for (const caller of batch.waiting) {
      caller.resolve(Array(caller.count).fill(closed));
    }
    return;
  }
  let raw: RawSpriteResult[];
  try {
    raw = await open.module.call("resolveSprites", [
      open.handle,
      batch.requests,
      batch.override,
    ]);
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
