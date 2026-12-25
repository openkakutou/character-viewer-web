import { describe, expect, it, vi } from "vitest";
import { type CallMessage, createWorkerModule } from "./worker-module.ts";

/** Stands for a worker: keeps what it is sent, and answers when the test says so (jsdom has no `Worker`). */
class FakeWorker extends EventTarget {
  sent: unknown[] = [];
  terminated = false;

  postMessage(message: unknown): void {
    this.sent.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  answers(data: unknown): void {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }

  get calls(): CallMessage[] {
    return this.sent.slice(1) as CallMessage[];
  }
}

function moduleIn(worker: FakeWorker, onLost = vi.fn()) {
  return createWorkerModule(worker as unknown as Worker, onLost);
}

describe("createWorkerModule", () => {
  it("tells the worker where the page is before any call", () => {
    const worker = new FakeWorker();

    moduleIn(worker);

    expect(worker.sent).toEqual([{ pageUrl: document.baseURI }]);
  });

  it("gives each call its own answer, whatever the order they come in", async () => {
    const worker = new FakeWorker();
    const module = moduleIn(worker);

    const first = module.call("closeSff", [1]);
    const second = module.call("closeSff", [2]);
    const [one, two] = worker.calls;
    worker.answers({ id: two?.id, answer: "of the second" });
    worker.answers({ id: one?.id, answer: "of the first" });

    expect(one).toMatchObject({ name: "closeSff", args: [1] });
    expect(await first).toBe("of the first");
    expect(await second).toBe("of the second");
  });

  it("rejects every call that waits, and those to come, when the module failed, and says it is lost once", async () => {
    const worker = new FakeWorker();
    const onLost = vi.fn();
    const module = moduleIn(worker, onLost);

    const first = module.call("closeSff", [1]);
    const second = module.call("closeSff", [2]);
    worker.answers({ id: worker.calls[0]?.id, failure: "failed to fetch" });

    await expect(first).rejects.toThrow("failed to fetch");
    await expect(second).rejects.toThrow("failed to fetch");
    await expect(module.call("closeSff", [3])).rejects.toThrow(
      "failed to fetch",
    );
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(worker.terminated).toBe(true);
  });

  it("is lost too when the worker itself stops", async () => {
    const worker = new FakeWorker();
    const onLost = vi.fn();
    const module = moduleIn(worker, onLost);

    const call = module.call("closeSff", [1]);
    worker.dispatchEvent(new ErrorEvent("error", { message: "out of memory" }));

    await expect(call).rejects.toThrow("out of memory");
    expect(onLost).toHaveBeenCalledTimes(1);
  });
});
