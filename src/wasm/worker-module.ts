// The page's side of the `character` module run in a worker: each call is one
// message, answered by one, matched by its number. The worker's side is
// character-worker.ts.
import type { CharacterModule, LibraryFunction } from "./character-module.ts";

/** First message: where the page is, for the worker to fetch the module's files beside it. */
export interface StartMessage {
  pageUrl: string;
}

export interface CallMessage {
  id: number;
  name: LibraryFunction;
  args: unknown[];
}

export type AnswerMessage =
  | { id: number; answer: unknown }
  | { id: number; failure: string };

interface Waiting {
  resolve: (answer: never) => void;
  reject: (reason: Error) => void;
}

/**
 * The module in `worker`. When the worker is lost (its script or the module
 * could not be loaded, or it ran out of memory), every call that waits is
 * rejected and `onLost` is told, for another module to be made.
 */
export function createWorkerModule(
  worker: Worker,
  onLost: () => void,
): CharacterModule {
  const waiting = new Map<number, Waiting>();
  let lastId = 0;
  let lostBecause: Error | null = null;

  function lose(reason: Error): void {
    if (lostBecause !== null) return;
    lostBecause = reason;
    worker.terminate();
    for (const call of waiting.values()) call.reject(reason);
    waiting.clear();
    onLost();
  }

  worker.addEventListener("message", (event: MessageEvent<AnswerMessage>) => {
    const message = event.data;
    const call = waiting.get(message.id);
    waiting.delete(message.id);
    if ("answer" in message) {
      call?.resolve(message.answer as never);
      return;
    }
    const reason = new Error(message.failure);
    call?.reject(reason);
    lose(reason);
  });
  worker.addEventListener("error", (event) => {
    lose(new Error(event.message || "the character module's worker stopped"));
  });

  const start: StartMessage = { pageUrl: document.baseURI };
  worker.postMessage(start);

  return {
    call(name, args, transfer = []) {
      if (lostBecause !== null) return Promise.reject(lostBecause);
      lastId += 1;
      const id = lastId;
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        const message: CallMessage = { id, name, args };
        worker.postMessage(message, transfer);
      });
    },
  };
}
