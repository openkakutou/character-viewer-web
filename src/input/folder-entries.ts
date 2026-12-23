// The one shape every folder-selection path hands to the character loader: a
// file plus its path relative to the folder the user picked (the kit's
// `<wuik-file-drop-zone directory>` reports exactly that for both its picker
// and a dropped folder). See
// .vibe/decisions/017-folder-only-input-def-files-parse-and-ported-resolution.md.

/** A gathered file plus its path relative to the folder the user picked. */
export interface GatheredFile {
  file: File;
  relativePath: string;
}
