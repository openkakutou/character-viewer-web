// The lines of a state as written (item "see the source"): the block of its
// file that defines it, with the file's name and the file's own line numbers.
// A `.cns` or `.cmd` block is cut out by the lines the library counts
// (`stateSpans`); a `.zss` block is the text the library gives, found in its
// file for the line it starts on. Read only: nothing is evaluated.
import {
  readFileAsBytes,
  resolveReferencedFile,
} from "../input/character-file-input.ts";
import type { GatheredFile } from "../input/folder-entries.ts";
import { toUtf8 } from "../input/legacy-text.ts";
import {
  type StateSpan,
  type StateSpansResult,
  stateSpans,
} from "../wasm/bridge.ts";
import type { WasmBridgeOptions } from "../wasm/bridge.ts";
import type { CharacterData } from "../wasm/types.ts";
import type { SourceKind } from "./source-highlight.ts";

export interface StateSource {
  file: string;
  kind: SourceKind;
  /** The first and last line of the block in its file (from 1); `null` for a `.zss` block the file does not hold as the library gave it. */
  firstLine: number | null;
  lastLine: number | null;
  text: string;
}

export interface StateSourceReader {
  read(state: number): Promise<StateSource[]>;
}

export interface StateSourceReaderOptions {
  character: CharacterData;
  files: readonly GatheredFile[];
  readFileBytes?: (file: File) => Promise<Uint8Array>;
  /** The library's `stateSpans`; injectable for testing. */
  spansOf?: (bytes: Uint8Array) => Promise<StateSpansResult>;
  bridgeOptions?: WasmBridgeOptions;
}

function baseName(path: string): string {
  return path.replace(/\\/g, "/").split("/").pop() ?? path;
}

function lineAt(text: string, index: number): number {
  return text.slice(0, index).split(/\r\n|\r|\n/).length;
}

export function createStateSourceReader(
  options: StateSourceReaderOptions,
): StateSourceReader {
  const readFileBytes = options.readFileBytes ?? readFileAsBytes;
  const spansOf =
    options.spansOf ?? ((bytes) => stateSpans(bytes, options.bridgeOptions));
  const textOf = new Map<string, Promise<string | null>>();
  const spansOfFile = new Map<string, Promise<StateSpan[]>>();

  function resolve(path: string): GatheredFile | null {
    const resolution = resolveReferencedFile(path, options.files);
    return resolution.status === "success" ? resolution.entry : null;
  }

  function text(path: string): Promise<string | null> {
    let found = textOf.get(path);
    if (found === undefined) {
      found = (async () => {
        const entry = resolve(path);
        if (entry === null) return null;
        try {
          const bytes = toUtf8(await readFileBytes(entry.file));
          return new TextDecoder().decode(bytes);
        } catch {
          return null;
        }
      })();
      textOf.set(path, found);
    }
    return found;
  }

  function spans(path: string, source: string): Promise<StateSpan[]> {
    let found = spansOfFile.get(path);
    if (found === undefined) {
      found = (async () => {
        // Copied into this page's own Uint8Array: the WASM boundary refuses
        // a typed array from another realm (the TextEncoder's, under jsdom).
        const result = await spansOf(
          new Uint8Array(new TextEncoder().encode(source)),
        );
        return result.ok ? result.spans : [];
      })();
      spansOfFile.set(path, found);
    }
    return found;
  }

  async function read(state: number): Promise<StateSource[]> {
    const merged = options.character.states?.find((s) => s.number === state);
    const zssParts = (merged?.parts ?? []).filter((part) => part.zss);
    const zssFiles = new Set(zssParts.map((part) => part.file));
    const candidates = new Set<string>(
      [
        options.character.constantsFile,
        options.character.commandFile,
        ...options.character.stateFiles,
        ...(merged?.parts ?? []).map((part) => part.file),
      ].filter((path) => path !== ""),
    );
    const sources: StateSource[] = [];
    const seen = new Set<string>();
    for (const path of candidates) {
      const entry = resolve(path);
      if (entry === null || seen.has(entry.relativePath)) continue;
      seen.add(entry.relativePath);
      if (zssFiles.has(path) || /\.zss$/i.test(path)) {
        for (const part of zssParts.filter((p) => p.file === path)) {
          const body = part.zss?.body ?? "";
          const file = await text(path);
          const at = file === null ? -1 : file.indexOf(body);
          const firstLine =
            file === null || at === -1 ? null : lineAt(file, at);
          sources.push({
            file: baseName(path),
            kind: "zss",
            firstLine,
            lastLine:
              firstLine === null
                ? null
                : firstLine + body.split("\n").length - 1,
            text: body,
          });
        }
        continue;
      }
      const file = await text(path);
      if (file === null) continue;
      const lines = file.split(/\r\n|\r|\n/);
      for (const span of await spans(path, file)) {
        if (span.kind !== "state" || span.number !== state) continue;
        sources.push({
          file: baseName(path),
          kind: "cns",
          firstLine: span.startLine,
          lastLine: span.endLine,
          text: lines.slice(span.startLine - 1, span.endLine).join("\n"),
        });
      }
    }
    return sources;
  }

  return { read };
}
