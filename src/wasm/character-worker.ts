// The worker that runs the `character` module: the in-thread module, called by
// messages (worker-module.ts), so that the page answers while a character is read.
import {
  type CharacterModule,
  createInThreadModule,
  sourceBesidePage,
} from "./character-module.ts";
import type {
  AnswerMessage,
  CallMessage,
  StartMessage,
} from "./worker-module.ts";

/** What this file uses of a worker's global scope, which the page's `lib.dom` does not type. */
interface WorkerScope {
  onmessage: ((event: MessageEvent<StartMessage | CallMessage>) => void) | null;
  postMessage(message: AnswerMessage, transfer: ArrayBuffer[]): void;
}

const scope = globalThis as unknown as WorkerScope;
let module: CharacterModule | null = null;

/** The buffers of the sprites' pixels, handed over instead of copied. */
function buffersOf(answer: unknown): ArrayBuffer[] {
  if (!Array.isArray(answer)) return [];
  const buffers: ArrayBuffer[] = [];
  for (const { pixels } of answer) {
    if (pixels instanceof Uint8Array)
      buffers.push(pixels.buffer as ArrayBuffer);
  }
  return buffers;
}

async function answerCall(
  asked: CharacterModule,
  { id, name, args }: CallMessage,
): Promise<void> {
  try {
    const answer = await asked.call(name, args as never);
    scope.postMessage({ id, answer }, buffersOf(answer));
  } catch (error) {
    const failure = error instanceof Error ? error.message : String(error);
    scope.postMessage({ id, failure }, []);
  }
}

scope.onmessage = ({ data }) => {
  if ("pageUrl" in data) {
    // A module that cannot load fails every call, and the page then makes another worker.
    module = createInThreadModule(sourceBesidePage(data.pageUrl), () => {});
    return;
  }
  if (module !== null) void answerCall(module, data);
};
