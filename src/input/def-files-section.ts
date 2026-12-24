// A deliberately minimal, narrow read of a `.def` file's own `[Files]`
// section — just enough to learn which sibling filenames it references
// (`sprite`/`anim`/`cns`), so a folder-based load (backlog item 015) can
// look those exact names up in the already-gathered folder listing before
// calling the real WASM `loadCharacter` bridge, which itself requires all
// four required files' bytes at once and so cannot answer "what does this
// .def reference" on its own. Mirrors the `character` Go library's own
// `def.Parse` key-to-field mapping exactly (see
// github.com/openkakutou/character's `def/parser.go`), but nothing else
// about `.def`'s grammar (comments, `[Info]`, palette/state-file lists,
// `.cmd`/`.zss` — this viewer never needs their bytes) is reimplemented —
// see
// .vibe/decisions/017-folder-only-input-def-files-parse-and-ported-resolution.md.

/** The 3 `.def` [Files] references this viewer needs to resolve a folder-loaded character. */
export interface DefFileReferences {
  spriteFile: string;
  animationFile: string;
  constantsFile: string;
  /** The `cmd` key: optional, a character may have no command file. */
  commandFile: string;
  /** The `model` key: the glTF binary of an OpenKakutou 3D character; empty for a sprite character. */
  modelFile: string;
}

const KEY_TO_FIELD: Readonly<Record<string, keyof DefFileReferences>> = {
  sprite: "spriteFile",
  anim: "animationFile",
  cns: "constantsFile",
  cmd: "commandFile",
  model: "modelFile",
};

/**
 * Reads only the `[Files]` section's `sprite`/`anim`/`cns` keys from a
 * `.def` file's text, case-insensitively for both the section name and the
 * keys (as real `.def` files are authored). Any other section or key is
 * ignored. A key not present in the file is left as an empty string, the
 * same "not referenced" meaning `character`'s own parser gives it.
 */
export function parseDefFileReferences(defText: string): DefFileReferences {
  const result: DefFileReferences = {
    spriteFile: "",
    animationFile: "",
    constantsFile: "",
    commandFile: "",
    modelFile: "",
  };

  let inFilesSection = false;

  for (const rawLine of defText.split(/\r\n|\r|\n/)) {
    const line = rawLine.trim();
    if (line === "") continue;

    const sectionMatch = line.match(/^\[([^\]]*)\]/);
    if (sectionMatch) {
      inFilesSection = sectionMatch[1].trim().toLowerCase() === "files";
      continue;
    }

    if (!inFilesSection) continue;

    const separatorIndex = line.indexOf("=");
    if (separatorIndex === -1) continue;

    const key = line.slice(0, separatorIndex).trim().toLowerCase();
    const field = KEY_TO_FIELD[key];
    if (!field) continue;

    // A trailing `;`-prefixed comment is real .def syntax, same as `.cns`/`.air`.
    const rawValue = line.slice(separatorIndex + 1).split(";")[0] ?? "";
    result[field] = rawValue.trim();
  }

  return result;
}

/** One state file entry of the `[Files]` section: `st`, `st0` to `stN` or `stcommon`, with its value as written. */
export interface StateFileEntry {
  key: string;
  path: string;
}

const STATE_KEY = /^st(\d*)$/;

/**
 * The state files a `.def` names, in the order Ikemen GO compiles them: `st`
 * and the numbered `stN` first (keys matching `^st[0-9]*$`, sorted with `st`
 * first and then by number), `stcommon` last (compiler.go l.8594-8600 and
 * l.8776-8800, ref 54d4148a). An empty value names nothing. `cns` is not
 * listed: it is the constants file, already read for itself.
 */
export function parseDefStateFiles(defText: string): StateFileEntry[] {
  const numbered: { order: number; entry: StateFileEntry }[] = [];
  let common: StateFileEntry | null = null;
  let inFilesSection = false;

  for (const rawLine of defText.split(/\r\n|\r|\n/)) {
    const line = rawLine.trim();
    const sectionMatch = line.match(/^\[([^\]]*)\]/);
    if (sectionMatch) {
      inFilesSection = sectionMatch[1].trim().toLowerCase() === "files";
      continue;
    }
    if (!inFilesSection) continue;

    const separatorIndex = line.indexOf("=");
    if (separatorIndex === -1) continue;
    const key = line.slice(0, separatorIndex).trim().toLowerCase();
    const path = (line.slice(separatorIndex + 1).split(";")[0] ?? "").trim();
    if (path === "") continue;

    if (key === "stcommon") {
      common = { key, path };
      continue;
    }
    const match = key.match(STATE_KEY);
    if (match === null) continue;
    const digits = match[1] ?? "";
    // "st" comes before "st0".
    const order = digits === "" ? -1 : Number(digits);
    numbered.push({ order, entry: { key, path } });
  }

  numbered.sort((a, b) => a.order - b.order);
  const entries = numbered.map((item) => item.entry);
  if (common !== null) entries.push(common);
  return entries;
}

const PALETTE_KEY = /^pal(\d+)$/;

/**
 * The palette file a character is drawn with before anyone picks another, as
 * Ikemen GO draws player one: palette 1, which is what a quick versus asks
 * for (system.go l.6523, `selectPalno := 1`) and what the first button of the
 * select screen maps to (start.lua); when no `pal1` is named, the lowest
 * numbered one (char.go l.4888-4906, "roll over to the first available one").
 * `pal.defaults` is not read: the engine uses it only for a slot nobody chose
 * a colour for (start.lua, "default palette for AI or no-input selection").
 * `null` when the `.def` names none. The pal keys may come in any order.
 */
export function defaultPaletteFile(defText: string): string | null {
  const byNumber = new Map<number, string>();
  let inFilesSection = false;

  for (const rawLine of defText.split(/\r\n|\r|\n/)) {
    const line = rawLine.trim();
    const sectionMatch = line.match(/^\[([^\]]*)\]/);
    if (sectionMatch) {
      inFilesSection = sectionMatch[1].trim().toLowerCase() === "files";
      continue;
    }
    if (!inFilesSection) continue;
    const separatorIndex = line.indexOf("=");
    if (separatorIndex === -1) continue;
    const key = line.slice(0, separatorIndex).trim().toLowerCase();
    const value = (line.slice(separatorIndex + 1).split(";")[0] ?? "").trim();
    if (value === "") continue;
    const match = key.match(PALETTE_KEY);
    if (match === null) continue;
    const number = Number(match[1]);
    if (!byNumber.has(number)) byNumber.set(number, value);
  }

  const first = byNumber.get(1);
  if (first !== undefined) return first;
  const lowest = Math.min(...byNumber.keys());
  return byNumber.get(lowest) ?? null;
}
