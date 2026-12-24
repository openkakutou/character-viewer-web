// The state files a `.def` names (`st`, `st0` to `stN`, `stcommon`), found in
// the folder the character was picked from and read, to be given to the
// `character` library under the entry as written (`load`'s seventh argument).
// A file is found by its name in the folder, as every other referenced file is
// (`resolveReferencedFile`); Ikemen GO's own search of the character's folder,
// then of its `data/` folder (compiler.go l.8776-8800, ref 54d4148a) has no
// other place to look in here, so a file it would take from `data/` (the
// common1.cns of the engine) is reported as not in the folder, which is a fact
// and not an error. Like Ikemen GO, a missing entry that is not a script falls
// back to its `<entry>.zss` sibling.
import type { StateFileReport } from "../wasm/types.ts";
import { resolveReferencedFile } from "./character-file-input.ts";
import type { StateFileEntry } from "./def-files-section.ts";
import type { GatheredFile } from "./folder-entries.ts";
import { toUtf8 } from "./legacy-text.ts";

export interface GatheredStateFiles {
  /** Bytes by `.def` entry as written (or `<entry>.zss` for a sibling script), what the library takes. */
  stateFiles: Record<string, Uint8Array>;
  reports: StateFileReport[];
}

type Resolved =
  | { status: "found"; key: string; entry: GatheredFile }
  | { status: "ambiguous"; candidates: string[] }
  | { status: "not-in-folder" };

function resolveEntry(path: string, files: readonly GatheredFile[]): Resolved {
  const direct = resolveReferencedFile(path, files);
  if (direct.status === "success") {
    return { status: "found", key: path, entry: direct.entry };
  }
  if (direct.status === "ambiguous") {
    return {
      status: "ambiguous",
      candidates: direct.candidates.map((candidate) => candidate.relativePath),
    };
  }
  if (path.toLowerCase().endsWith(".zss")) return { status: "not-in-folder" };

  const siblingPath = `${path}.zss`;
  const sibling = resolveReferencedFile(siblingPath, files);
  if (sibling.status === "success") {
    return { status: "found", key: siblingPath, entry: sibling.entry };
  }
  return { status: "not-in-folder" };
}

export async function gatherStateFiles(
  entries: readonly StateFileEntry[],
  files: readonly GatheredFile[],
  readFileBytes: (file: File) => Promise<Uint8Array>,
): Promise<GatheredStateFiles> {
  const stateFiles: Record<string, Uint8Array> = {};
  const failures = new Map<string, string>();
  const reports: StateFileReport[] = [];

  for (const { key, path } of entries) {
    const resolved = resolveEntry(path, files);
    if (resolved.status === "ambiguous") {
      reports.push({
        key,
        path,
        status: "ambiguous",
        candidates: resolved.candidates,
      });
      continue;
    }
    if (resolved.status === "not-in-folder") {
      reports.push({ key, path, status: "not-in-folder" });
      continue;
    }

    const failure = failures.get(resolved.key);
    if (failure !== undefined) {
      reports.push({ key, path, status: "unreadable", message: failure });
      continue;
    }
    if (stateFiles[resolved.key] === undefined) {
      try {
        stateFiles[resolved.key] = toUtf8(
          await readFileBytes(resolved.entry.file),
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        failures.set(resolved.key, message);
        reports.push({ key, path, status: "unreadable", message });
        continue;
      }
    }
    reports.push({ key, path, status: "read", file: resolved.entry.file.name });
  }
  return { stateFiles, reports };
}

function sameFile(a: string, b: string): boolean {
  const normal = (text: string): string =>
    text.replace(/\\/g, "/").toLowerCase();
  return normal(a) === normal(b);
}

/**
 * Marks as `error`, with the library's message, each file read that the
 * library could not parse: its `stateErrors` (a state file) and the `error` of
 * its `scripts` (a `.zss`). What the library says of a file that was never
 * given to it is dropped: the report already says it is not in the folder.
 */
export function applyLibraryErrors(
  reports: readonly StateFileReport[],
  library: {
    stateErrors?: readonly { file: string; error: string }[];
    scripts?: readonly { file: string; error?: string }[];
  },
): StateFileReport[] {
  const problems: { file: string; message: string }[] = [];
  for (const item of library.stateErrors ?? []) {
    problems.push({ file: item.file, message: item.error });
  }
  for (const item of library.scripts ?? []) {
    if (item.error !== undefined && item.error !== "") {
      problems.push({ file: item.file, message: item.error });
    }
  }

  return reports.map((report) => {
    if (report.status !== "read") return report;
    const problem = problems.find(
      (candidate) =>
        sameFile(candidate.file, report.path) ||
        (report.file !== undefined && sameFile(candidate.file, report.file)),
    );
    if (problem === undefined) return report;
    return { ...report, status: "error", message: problem.message };
  });
}
