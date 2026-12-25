// The lines of a state as written (item "see the source"): the block of its
// file that defines it, with the file's name and the file's own line numbers.
// A `.cns` or `.cmd` block is cut out by the lines the library counts
// (`stateSpans`); a `.zss` block is the text the library gives, found in its
// file for the line it starts on. Read only: nothing is evaluated.
import type { AttackType } from "../character-text/state-attacks.ts";
import {
  readFileAsBytes,
  resolveReferencedFile,
} from "../input/character-file-input.ts";
import type { GatheredFile } from "../input/folder-entries.ts";
import { toUtf8 } from "../input/legacy-text.ts";
import {
  type ActionSpan,
  type ActionSpansResult,
  type StateSpan,
  type StateSpansResult,
  actionSpans,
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
  /** The line (of the file) the person came for, when there is one in the block. */
  markedLine: number | null;
}

/** What to point at in a state's lines. */
export type StateMark =
  /** The line that says which animation the state plays (`anim = 191`). */
  | { kind: "anim" }
  /** The line of the `ChangeState` that leads to this state. */
  | { kind: "changeState"; target: number }
  /** The line that names a sound of the character's own `.snd` (a PlaySnd `value`, a HitDef's `hitsound` or `guardsound`). */
  | { kind: "sound"; group: number; sample: number }
  /** The line of an attack that says what it takes (`damage`, or the `value` of a TargetLifeAdd; its `type` line when it sets none): the one of this type at this place (from 0) among them. */
  | { kind: "attack"; type: AttackType; index: number };

export interface StateSourceReader {
  read(state: number, mark?: StateMark): Promise<StateSource[]>;
  /** The lines of an action of the `.air`; `frame` (from 0) is the frame to point at. */
  readAnimation(number: number, frame?: number): Promise<StateSource[]>;
}

export interface StateSourceReaderOptions {
  character: CharacterData;
  files: readonly GatheredFile[];
  readFileBytes?: (file: File) => Promise<Uint8Array>;
  /** The library's `stateSpans`; injectable for testing. */
  spansOf?: (bytes: Uint8Array) => Promise<StateSpansResult>;
  /** The library's `actionSpans`; injectable for testing. */
  actionSpansOf?: (bytes: Uint8Array) => Promise<ActionSpansResult>;
  bridgeOptions?: WasmBridgeOptions;
  /** Reads the states the character was loaded without (the text of a `.zss` block); awaited before a state is read. */
  readStates?: () => Promise<unknown>;
}

function baseName(path: string): string {
  return path.replace(/\\/g, "/").split("/").pop() ?? path;
}

/**
 * The line, in the block's own numbering, that a mark points at: the `anim =`
 * line of a state's header, or the `value =` line of a `ChangeState` that names
 * the target (`.cns`, `.cmd`) or the line that has both (`.zss`). `null` when
 * the block has none, for the popup then to open at the top.
 */
export function markedLineOf(
  lines: readonly string[],
  firstLine: number,
  kind: SourceKind,
  mark: StateMark,
): number | null {
  if (mark.kind === "anim") {
    const pattern = kind === "zss" ? /\banim\s*[=:]/i : /^\s*anim\s*=/i;
    const at = lines.findIndex((line) => pattern.test(line));
    return at < 0 ? null : firstLine + at;
  }
  if (mark.kind === "attack") return attackLine(lines, firstLine, kind, mark);
  if (mark.kind === "sound") {
    const named = `\\b(?:value|hitsound|guardsound)\\s*[=:]\\s*[sS]?\\s*${mark.group}\\s*,\\s*${mark.sample}\\b`;
    const at = lines.findIndex((line) => new RegExp(named, "i").test(line));
    return at < 0 ? null : firstLine + at;
  }
  const target = String(mark.target);
  if (kind === "zss") {
    const at = lines.findIndex(
      (line) =>
        /changestate/i.test(line) && new RegExp(`\\b${target}\\b`).test(line),
    );
    return at < 0 ? null : firstLine + at;
  }
  // A controller starts at a `[State` line: the value line to find is the one in a block whose type is ChangeState.
  let blockStart = 0;
  for (let at = 0; at <= lines.length; at += 1) {
    const endOfBlock = at === lines.length || /^\s*\[/.test(lines[at] ?? "");
    if (!endOfBlock) continue;
    const block = lines.slice(blockStart, at);
    if (block.some((line) => /^\s*type\s*=\s*changestate\b/i.test(line))) {
      const valueAt = block.findIndex((line) =>
        new RegExp(`^\\s*value\\s*=\\s*${target}\\b`, "i").test(line),
      );
      if (valueAt >= 0) return firstLine + blockStart + valueAt;
    }
    blockStart = at;
  }
  return null;
}

/** The line of an attack that says what it takes, else the one that says its type. */
function attackLine(
  lines: readonly string[],
  firstLine: number,
  kind: SourceKind,
  { type, index }: Extract<StateMark, { kind: "attack" }>,
): number | null {
  const separator = kind === "zss" ? ":" : "=";
  const amount = type === "TargetLifeAdd" ? "value" : "damage";
  const takes = new RegExp(`(?:^|[\\s;{])${amount}\\s*${separator}`, "i");
  const opens =
    kind === "zss"
      ? new RegExp(`\\b${type}\\s*\\{`, "i")
      : new RegExp(`^\\s*type\\s*=\\s*${type}\\b`, "i");
  const openings = lines.flatMap((line, at) => (opens.test(line) ? [at] : []));
  const opening = openings[index];
  if (opening === undefined) return null;
  // The parameters of a `.cns` controller stand on both sides of its `type`, up to the next `[`; a `.zss` one is a block of braces.
  const isEdge = (line: string): boolean =>
    kind === "zss" ? line.includes("}") : /^\s*\[/.test(line);
  let start = opening;
  while (kind !== "zss" && start > 0 && !isEdge(lines[start] ?? "")) start -= 1;
  let end = opening + 1;
  while (end < lines.length && !isEdge(lines[end] ?? "")) end += 1;
  const taking = lines
    .slice(start, end + 1)
    .findIndex((line) => takes.test(line));
  return firstLine + (taking < 0 ? opening : start + taking);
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

  const airSpansOfFile = new Map<string, Promise<ActionSpan[]>>();
  const airSpansOf =
    options.actionSpansOf ??
    ((bytes) => actionSpans(bytes, options.bridgeOptions));

  function airSpans(path: string, source: string): Promise<ActionSpan[]> {
    let found = airSpansOfFile.get(path);
    if (found === undefined) {
      found = (async () => {
        const result = await airSpansOf(
          new Uint8Array(new TextEncoder().encode(source)),
        );
        return result.ok ? result.spans : [];
      })();
      airSpansOfFile.set(path, found);
    }
    return found;
  }

  async function readAnimation(
    number: number,
    frame?: number,
  ): Promise<StateSource[]> {
    const path = options.character.animationFile;
    if (path === "") return [];
    const file = await text(path);
    if (file === null) return [];
    const lines = file.split(/\r\n|\r|\n/);
    const sources: StateSource[] = [];
    for (const span of await airSpans(path, file)) {
      if (span.number !== number) continue;
      const marked =
        frame === undefined
          ? undefined
          : span.frames.find((candidate) => candidate.index === frame);
      sources.push({
        file: baseName(path),
        kind: "cns",
        firstLine: span.startLine,
        lastLine: span.endLine,
        text: lines.slice(span.startLine - 1, span.endLine).join("\n"),
        markedLine: marked?.line ?? null,
      });
    }
    return sources;
  }

  async function read(state: number, mark?: StateMark): Promise<StateSource[]> {
    await options.readStates?.();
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
            markedLine:
              mark === undefined || firstLine === null
                ? null
                : markedLineOf(body.split("\n"), firstLine, "zss", mark),
          });
        }
        continue;
      }
      const file = await text(path);
      if (file === null) continue;
      const lines = file.split(/\r\n|\r|\n/);
      for (const span of await spans(path, file)) {
        if (span.kind !== "state" || span.number !== state) continue;
        const block = lines.slice(span.startLine - 1, span.endLine);
        sources.push({
          file: baseName(path),
          kind: "cns",
          firstLine: span.startLine,
          lastLine: span.endLine,
          text: block.join("\n"),
          markedLine:
            mark === undefined
              ? null
              : markedLineOf(block, span.startLine, "cns", mark),
        });
      }
    }
    return sources;
  }

  return { read, readAnimation };
}
