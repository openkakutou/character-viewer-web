// The `character` library behind one message interface: a function of its
// `OpenKakutouCharacter` global named, its arguments given, its answer awaited.
// Two implementations: `createInThreadModule` here, which loads `wasm_exec.js`
// and `character.wasm` where it runs (see
// .vibe/decisions/002-wasm-bridge-loading-and-result-shape.md for the
// `Function`-executed glue and the unawaited `go.run`), and
// `createWorkerModule` (worker-module.ts), which has a worker run the first
// one, so that the page answers while the library reads a character.

/** The `{character, error}` shape returned by `load`. */
export interface RawLoadResult {
  character: string | null;
  error: string | null;
}

/** The `{states, error}` shape returned by `loadStates`. */
export interface RawStatesResult {
  states: string | null;
  error: string | null;
}

/** The `{pixels, width, height, error}` shape returned per request by `resolveSprites`. */
export interface RawSpriteResult {
  pixels: Uint8Array | null;
  width: number;
  height: number;
  error: string | null;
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

/** The functions of the library this app calls, as it names them. A sheet is the handle `openSff` gives. */
export interface CharacterLibrary {
  load(
    defBytes: Uint8Array,
    airBytes: Uint8Array,
    sheet: number,
    cnsBytes: Uint8Array,
    sndBytes: null,
    cmdBytes: Uint8Array | null,
    stateFiles: Record<string, Uint8Array> | null,
    movelistFiles: null,
    options: { controllers: boolean },
  ): RawLoadResult;
  loadStates(
    defBytes: Uint8Array,
    cnsBytes: Uint8Array,
    cmdBytes: Uint8Array | null,
    stateFiles: Record<string, Uint8Array> | null,
    options: { light: boolean },
  ): RawStatesResult;
  openSff(sffBytes: Uint8Array): { sheet: number | null; error: string | null };
  closeSff(sheet: number): { closed: boolean; error: string | null };
  resolveSprites(
    sheet: number,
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

export type LibraryFunction = keyof CharacterLibrary;

export interface CharacterModule {
  /**
   * Calls a function of the library. The buffers of `transfer` are given up:
   * whoever calls must not read them again.
   */
  call<Name extends LibraryFunction>(
    name: Name,
    args: Parameters<CharacterLibrary[Name]>,
    transfer?: ArrayBuffer[],
  ): Promise<ReturnType<CharacterLibrary[Name]>>;
}

/** Where the module comes from. Defaults to the files served beside the page. */
export interface ModuleSource {
  /** Fetches `wasm_exec.js`'s source text. */
  fetchWasmExecSource: () => Promise<string>;
  /** Fetches `character.wasm`'s raw bytes. */
  fetchWasmBytes: () => Promise<Uint8Array>;
}

/** The `Go` runtime instance `wasm_exec.js` (via `new globalThis.Go()`) produces. */
interface GoRuntime {
  importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

async function fetched(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `failed to fetch ${url}: ${response.status} ${response.statusText}`,
    );
  }
  return response;
}

/** The two files as the page at `pageUrl` is served with. */
export function sourceBesidePage(pageUrl: string): ModuleSource {
  return {
    async fetchWasmExecSource() {
      const response = await fetched(
        new URL("./wasm/wasm_exec.js", pageUrl).href,
      );
      return response.text();
    },
    async fetchWasmBytes() {
      const response = await fetched(
        new URL("./wasm/character.wasm", pageUrl).href,
      );
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}

function libraryGlobal(): CharacterLibrary {
  return (globalThis as unknown as { OpenKakutouCharacter: CharacterLibrary })
    .OpenKakutouCharacter;
}

async function instantiate(source: ModuleSource): Promise<void> {
  // Both are fetched at once: the 6 MB binary does not wait for the 17 KB glue.
  const [wasmExecSource, wasmBytes] = await Promise.all([
    source.fetchWasmExecSource(),
    source.fetchWasmBytes(),
  ]);
  // wasm_exec.js assigns `globalThis.Go = class {...}` itself, so executing
  // its source as a function body works the same in a page, in a worker and
  // under jsdom. See the ADR referenced above.
  new Function(wasmExecSource)();

  const go = new (globalThis as unknown as { Go: new () => GoRuntime }).Go();
  const { instance } = await WebAssembly.instantiate(
    wasmBytes as BufferSource,
    go.importObject,
  );
  // Not awaited: Go's main() registers OpenKakutouCharacter synchronously
  // before blocking forever in select{}, so go.run never settles. See the ADR.
  go.run(instance);
}

/**
 * The module in the thread that calls this. It starts loading at once; when it
 * cannot, every call is rejected with the reason and `onLost` is told, for
 * another one to be made.
 */
export function createInThreadModule(
  source: ModuleSource,
  onLost: () => void,
): CharacterModule {
  const ready = instantiate(source);
  ready.catch(onLost);
  return {
    async call(name, args) {
      await ready;
      // The cast: TypeScript does not relate a function and its arguments through a generic name.
      const answer = libraryGlobal()[name] as (
        ...args: unknown[]
      ) => ReturnType<CharacterLibrary[typeof name]>;
      return answer(...args);
    },
  };
}
