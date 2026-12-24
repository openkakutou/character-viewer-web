import { describe, expect, it } from "vitest";
import { MS_PER_TICK, createTickClock } from "./animation-timing.ts";

describe("createTickClock", () => {
  function clock(start = 0) {
    let now = start;
    return {
      at(value: number) {
        now = value;
      },
      tick: createTickClock(() => now),
    };
  }

  it("waits a whole frame when it is started, as MS_PER_TICK says", () => {
    const { tick } = clock(1000);
    expect(tick.delay(6)).toBeCloseTo(6 * MS_PER_TICK, 5);
  });

  it("takes from the next frame what a late one lost, so the cadence is the .air's, not the .air's plus the drawing", () => {
    const { at, tick } = clock(0);
    expect(tick.delay(6)).toBeCloseTo(100, 5); // frame 1 ends at 100
    at(130); // the timer fired 30 ms late: the drawing took the time
    expect(tick.delay(6)).toBeCloseTo(70, 5); // frame 2 ends at 200, not at 230
    at(200);
    expect(tick.delay(3)).toBeCloseTo(50, 5);
  });

  it("does not hurry to catch up when it fell far behind: it starts again from now", () => {
    const { at, tick } = clock(0);
    tick.delay(6);
    at(5000);
    expect(tick.delay(6)).toBeCloseTo(100, 5);
  });

  it("starts from now again after a reset: a pause, a step, another animation", () => {
    const { at, tick } = clock(0);
    tick.delay(6);
    tick.reset();
    at(900);
    expect(tick.delay(3)).toBeCloseTo(50, 5);
  });
});
