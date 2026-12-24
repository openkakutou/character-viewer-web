/**
 * Bytes of a text file as UTF-8. The `character` library reads text as UTF-8
 * and turns any other byte into U+FFFD, so the names of a command file saved
 * in Shift-JIS (many Japanese characters are) would come back as runs of
 * replacement characters, several different names alike. Text that is valid
 * UTF-8, ASCII included, is returned as it is; otherwise it is read as
 * Shift-JIS, the encoding such files use, and written again as UTF-8.
 * Shortcut: Shift-JIS is the only legacy encoding tried; upgrade if a
 * character in another one turns up.
 */
export function toUtf8(bytes: Uint8Array): Uint8Array {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return bytes;
  } catch {
    const text = new TextDecoder("shift_jis").decode(bytes);
    // Copied into this page's own Uint8Array: the WASM boundary refuses a
    // typed array from another realm (the TextEncoder's, under jsdom).
    return new Uint8Array(new TextEncoder().encode(text));
  }
}
