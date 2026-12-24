// Pure `.air` Animation/Frame timing helpers shared by every screen that
// plays or exports an Animation (the debug Animation Player, item 007; the
// in-game preview and Special Moves list, items 008/009; the GIF export
// pipeline, item 014) — kept in their own dependency-free module rather than
// living inside `animation-player.ts` so a consumer that isn't itself a
// playback screen (`../export/gif-export.ts`) can import them without also
// depending on `animation-player.ts`'s own DOM-rendering code, which in turn
// depends on the export module for its own "Export GIF"/"Export Stand"
// buttons — see .vibe/decisions/015-gif-export-frame-compositing.md.
// Re-exported from `animation-player.ts` so every existing import site keeps
// working unchanged.
import type { Frame } from "../wasm/types.ts";

/** One game tick, in milliseconds — MUGEN/Ikemen GO's standard 60-ticks/second engine rate. */
export const MS_PER_TICK = 1000 / 60;

/**
 * How long (in ticks) a frame should hold before advancing. A non-positive
 * value — including MUGEN's real "-1 = hold forever" convention — is
 * clamped to a minimum 1-tick hold; true infinite-hold semantics are out of
 * scope for this item.
 */
export function effectiveTickDuration(frame: Frame): number {
  return Math.max(frame.time, 1);
}

/**
 * A frame is blank when its sprite reference uses the `.air` "no sprite
 * shown" sentinel — any negative value on `group` and/or `image`, not just
 * the `-1,-1` pair — matching the `character` library's own `IsBlank()`
 * convention.
 */
export function isBlankFrame(frame: Frame): boolean {
  return frame.group < 0 || frame.image < 0;
}

/** Past this lag (ms) a stage starts its cadence again from now instead of hurrying to catch up. */
const MAX_LAG_MS = 250;

/**
 * The delay before a frame ends, kept against the clock instead of added to
 * the time the frame took to draw: a stage that draws late (a 3D model on a
 * slow machine) takes the lost time off the next frame, so an action lasts
 * the ticks its `.air` says. After a pause, a step or a change of animation,
 * `reset` starts the cadence again from now.
 */
export interface TickClock {
  /** The delay before the frame just shown, of `ticks`, ends. */
  delay(ticks: number): number;
  reset(): void;
}

export function createTickClock(
  now: () => number = () => performance.now(),
): TickClock {
  let due: number | null = null;
  return {
    delay(ticks) {
      const current = now();
      if (due === null || due < current - MAX_LAG_MS) due = current;
      due += ticks * MS_PER_TICK;
      return Math.max(0, due - current);
    },
    reset() {
      due = null;
    },
  };
}
