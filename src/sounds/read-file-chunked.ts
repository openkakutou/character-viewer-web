/**
 * The bytes of a file read in pieces. A `.snd` can weigh over 100 MB: read in
 * one go, the browser hands over the whole buffer in one task, a freeze of
 * about a tenth of a second or more; read in pieces of a few MB, each is a task
 * of a millisecond or two and the page stays responsive while the file comes in.
 */
const PIECE_SIZE = 4 * 1024 * 1024;

function readPiece(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error("FileReader did not return an ArrayBuffer"));
      }
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error("failed to read file"));
    };
    reader.readAsArrayBuffer(blob);
  });
}

export async function readFileChunked(
  file: File,
  pieceSize = PIECE_SIZE,
  onProgress?: (done: number, total: number) => void,
): Promise<Uint8Array> {
  const bytes = new Uint8Array(file.size);
  for (let offset = 0; offset < file.size; offset += pieceSize) {
    const piece = await readPiece(file.slice(offset, offset + pieceSize));
    bytes.set(new Uint8Array(piece), offset);
    onProgress?.(Math.min(offset + pieceSize, file.size), file.size);
  }
  return bytes;
}
