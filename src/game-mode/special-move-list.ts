// The in-game preview's Special Moves list (backlog item 009): a
// scrollable list of one button per Statedef (State); clicking one
// force-plays that state's associated animation live in its own preview
// stage — a direct Statedef trigger (like a MUGEN/Ikemen debug menu), not a
// simulation of real command input (evaluating `.cmd` files or `.cns`
// trigger expressions is explicitly out of scope, see the backlog item).
// This is a near-twin of item 008's `animation-triggers.ts` rather than an
// addition to it, and reuses the same pure timing/decode/draw helpers that
// module already reuses from `animation-player.ts`/`sprite-browser.ts` —
// see .vibe/decisions/013-special-moves-own-section-not-merged-into-in-game-preview.md
// for why this is its own section with its own stage instead of a second
// list feeding item 008's own state machine.
import { onLocaleChange, t } from "../i18n/i18n.ts";
import { composeAnimationBox } from "../viewer/animation-box.ts";
import type { AnimationBox } from "../viewer/animation-box.ts";
import {
  MS_PER_TICK,
  computeNextFrameIndex,
  effectiveTickDuration,
  isBlankFrame,
} from "../viewer/animation-player.ts";
import {
  type StagePlacement,
  defaultDrawStagePixels,
} from "../viewer/stage-draw.ts";
import { createViewportFit } from "../viewer/viewport-fit.ts";
import {
  type SpritePixelResult,
  type WasmBridgeOptions,
  resolveSpritePixels as defaultResolveSpritePixels,
} from "../wasm/bridge.ts";
import type {
  Animation,
  CharacterData,
  Frame,
  Sprite,
  StateDef,
} from "../wasm/types.ts";

export interface SpecialMoveListOptions {
  /** Decodes sprite pixels. Defaults to the real WASM bridge; injectable for testing. */
  resolveSpritePixels?: (
    sffBytes: Uint8Array,
    requests: readonly (readonly [number, number])[],
    overridePaletteBytes: Uint8Array | null,
    options?: WasmBridgeOptions,
  ) => Promise<SpritePixelResult[]>;
  /** Forwarded to the default resolveSpritePixels; ignored if resolveSpritePixels is overridden. */
  bridgeOptions?: WasmBridgeOptions;
  /** Draws decoded pixels onto the preview canvas. Defaults to the real canvas 2D draw; injectable for testing. */
  drawPixels?: (
    canvas: HTMLCanvasElement,
    pixels: Uint8Array,
    width: number,
    height: number,
    /** The frame's place in the whole animation's box; absent for a sprite that is not in the sprite list. */
    placed?: StagePlacement,
  ) => void;
}

/**
 * Returned by `renderSpecialMoveList` so the workspace shell (item 020's
 * auto-pause-on-navigate-away convention) can stop playback from outside
 * without a full re-render, same shape as the other game-mode/viewer
 * playback handles.
 */
export interface SpecialMoveListHandle {
  /** Stops playback at the current frame, a no-op if nothing is playing. */
  pause(): void;
}

const noopHandle: SpecialMoveListHandle = {
  pause() {},
};

/**
 * `renderSpecialMoveList` is only ever really invoked once per session, but
 * tests call it repeatedly — torn down at the top of every call, before a
 * fresh one is made, so a locale-change subscription from a previous call
 * never accumulates or fires against content no longer on the page. See
 * .vibe/decisions/019-i18n-integration-approach.md.
 */
let currentUnsubscribeLocaleChange: (() => void) | undefined;
/** Same shape, for the stage viewport's size watcher. */
let currentDestroyViewportFit: (() => void) | undefined;

/**
 * Resolves the Animation a Statedef's "anim" header field points at, or
 * `null` when there is no clearly associated animation:
 * - "anim" held an unevaluated MUGEN/Ikemen trigger expression (recorded in
 *   `headerExprs.anim` instead of the typed field) — evaluating it is out
 *   of scope for this app (see the backlog item's own Description).
 * - the resolved number (the literal "anim" value, or the state's own
 *   `number` when "anim" was left at its "not set" zero value, per
 *   MUGEN/Ikemen's own default) matches none of the loaded animations.
 */
export function resolveStateAnimation(
  stateDef: StateDef,
  animations: readonly Animation[],
): Animation | null {
  if (stateDef.headerExprs.anim !== undefined) return null;
  const resolvedNumber = stateDef.anim === 0 ? stateDef.number : stateDef.anim;
  return animations.find((a) => a.number === resolvedNumber) ?? null;
}

/**
 * Renders the Special Moves list into `root`, replacing its previous
 * content (and any in-flight playback/decode state) entirely.
 * `character === null` or `sffBytes === null` (nothing loaded yet) renders
 * nothing, mirroring the sibling game-mode/viewer sections' own convention.
 */
export function renderSpecialMoveList(
  root: HTMLElement,
  character: CharacterData | null,
  sffBytes: Uint8Array | null,
  options: SpecialMoveListOptions = {},
): SpecialMoveListHandle {
  currentUnsubscribeLocaleChange?.();
  currentUnsubscribeLocaleChange = undefined;
  currentDestroyViewportFit?.();
  currentDestroyViewportFit = undefined;
  root.replaceChildren();
  if (character === null || sffBytes === null) return noopHandle;
  // Narrowed into a fresh binding: TS does not carry a parameter's narrowed
  // type into a nested closure since it can't prove the parameter isn't
  // reassigned before the closure runs.
  const sffBytesNonNull: Uint8Array = sffBytes;

  const resolvePixels =
    options.resolveSpritePixels ?? defaultResolveSpritePixels;
  const drawPixels = options.drawPixels ?? defaultDrawStagePixels;

  const panel = document.createElement("div");
  panel.className = "special-move-list";

  const header = document.createElement("wuik-section-header");
  header.className = "special-move-list__header";
  header.setAttribute("heading", t("specialMoveList.heading", "Special moves"));
  header.setAttribute(
    "description",
    t(
      "specialMoveList.description",
      "Click a state to play the animation it uses; states with no animation are marked.",
    ),
  );
  panel.appendChild(header);

  if (character.stateDefs.length === 0) {
    const empty = document.createElement("p");
    empty.className = "special-move-list__empty";
    empty.textContent = t("specialMoveList.empty", "No Statedefs found.");
    panel.appendChild(empty);
    root.appendChild(panel);
    return noopHandle;
  }

  const sortedStateDefs = [...character.stateDefs].sort(
    (a, b) => a.number - b.number,
  );

  const body = document.createElement("div");
  body.className = "special-move-list__body";

  const list = document.createElement("ul");
  list.className = "special-move-list__list";
  list.setAttribute("aria-label", t("specialMoveList.listLabel", "States"));

  const preview = document.createElement("wuik-panel");
  preview.className = "special-move-list__preview";

  const nowPlaying = document.createElement("p");
  nowPlaying.className = "special-move-list__now-playing";
  nowPlaying.textContent = t(
    "specialMoveList.nowPlayingNone",
    "No state selected.",
  );

  const stage = document.createElement("wuik-viewport");
  stage.className = "special-move-list__stage";
  const canvas = document.createElement("canvas");
  canvas.className = "special-move-list__canvas";
  canvas.hidden = true;
  stage.appendChild(canvas);
  const viewportFit = createViewportFit(stage);
  currentDestroyViewportFit = viewportFit.destroy;

  const status = document.createElement("p");
  status.className = "special-move-list__status";

  preview.append(nowPlaying, stage, status);
  body.append(list, preview);
  panel.appendChild(body);
  root.appendChild(panel);

  let currentAnimation: Animation | null = null;
  const spriteByKey = new Map<string, Sprite>();
  for (const group of character.sprites) {
    for (const sprite of group.sprites) {
      spriteByKey.set(`${sprite.group},${sprite.image}`, sprite);
    }
  }
  let box: AnimationBox | null = null;
  let needsFit = true;
  let currentFrameIndex = 0;
  let currentStateNumber: number | null = null;
  let playing = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let activeButton: HTMLElement | null = null;
  // Guards against a slower, superseded decode overwriting a newer state's
  // preview — same pattern as the sprite browser, animation player, and
  // item 008's animation-triggers.
  let selectionToken = 0;

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function currentFrame(): Frame | null {
    if (currentAnimation === null) return null;
    return currentAnimation.frames[currentFrameIndex] ?? null;
  }

  // Whether `status` is currently showing one of this module's own
  // translatable texts ("blank"/"loading") — retranslated on a locale
  // change; a raw WASM/bridge decode error or the empty "shown" state is
  // left untouched. `showUnavailable`'s own status is tracked separately
  // (`nowPlayingState`'s "selected-no-anim" kind drives it instead, see
  // below), since it skips this decode pipeline entirely.
  let previewStatusKind: "blank" | "loading" | "error" | "shown" = "shown";

  function showDecodeError(token: number, message: string): void {
    if (token !== selectionToken) return; // superseded by a later trigger
    canvas.hidden = true;
    previewStatusKind = "error";
    status.textContent = message;
    status.className =
      "special-move-list__status special-move-list__status--error";
  }

  function showFrame(): void {
    const frame = currentFrame();
    if (!frame) return;
    const token = ++selectionToken;

    if (isBlankFrame(frame)) {
      canvas.hidden = true;
      previewStatusKind = "blank";
      status.textContent = t(
        "specialMoveList.blankFrame",
        "Blank frame (no sprite for this frame).",
      );
      status.className =
        "special-move-list__status special-move-list__status--blank";
      return;
    }

    // The frame already on screen stays until the next one is drawn, so
    // playback does not blink; "Loading…" is only for a stage showing
    // nothing yet.
    if (canvas.hidden) {
      previewStatusKind = "loading";
      status.textContent = t("specialMoveList.loading", "Loading…");
      status.className = "special-move-list__status";
    }

    resolvePixels(
      sffBytesNonNull,
      [[frame.group, frame.image]],
      null,
      options.bridgeOptions,
    )
      .then(([result]) => {
        if (token !== selectionToken) return; // superseded by a later trigger

        if (!result.ok) {
          showDecodeError(token, result.error);
          return;
        }

        const placement = box?.placements[currentFrameIndex] ?? null;
        drawPixels(
          canvas,
          result.pixels,
          result.width,
          result.height,
          box === null || placement === null ? undefined : { box, placement },
        );
        canvas.hidden = false;
        if (needsFit) {
          needsFit = false;
          viewportFit.fit();
        }
        previewStatusKind = "shown";
        status.textContent = "";
        status.className = "special-move-list__status";
      })
      .catch((err: unknown) => {
        // A rejected promise (e.g. the WASM bridge itself failing to load)
        // degrades to the same clear error status as an ok:false result,
        // never a silent crash or an unhandled rejection.
        showDecodeError(
          token,
          err instanceof Error ? err.message : String(err),
        );
      });
  }

  function scheduleNextTick(): void {
    clearTimer();
    const frame = currentFrame();
    if (!frame || !currentAnimation) return;
    const animation = currentAnimation;
    const ticks = effectiveTickDuration(frame);
    timer = setTimeout(() => {
      // Always loops: an in-game preview keeps playing until another state
      // is triggered or playback is stopped, same as item 008's own
      // animation triggers (no opt-in loop checkbox).
      const next = computeNextFrameIndex(
        currentFrameIndex,
        animation.frames.length,
        animation.loopStart,
        true,
      );
      if (next === null) return; // a 0-frame animation; nothing to advance to
      currentFrameIndex = next;
      showFrame();
      scheduleNextTick();
    }, ticks * MS_PER_TICK);
  }

  /** `nowPlaying`'s current content, as data rather than a pre-formatted
   * string — retranslated in place on a locale change by re-running
   * `updateNowPlaying` from whichever state is currently active. */
  type NowPlayingState =
    | { kind: "none" }
    | { kind: "playing"; state: number; animation: number }
    | { kind: "stopped"; state: number }
    | { kind: "selected-no-animation"; state: number };
  let nowPlayingState: NowPlayingState = { kind: "none" };

  function updateNowPlaying(): void {
    switch (nowPlayingState.kind) {
      case "none":
        nowPlaying.textContent = t(
          "specialMoveList.nowPlayingNone",
          "No state selected.",
        );
        return;
      case "playing":
        nowPlaying.textContent = t(
          "specialMoveList.nowPlayingPlaying",
          "Now playing: State {{state}} — Animation {{anim}}",
          {
            state: String(nowPlayingState.state),
            anim: String(nowPlayingState.animation),
          },
        );
        return;
      case "stopped":
        nowPlaying.textContent = t(
          "specialMoveList.nowPlayingStopped",
          "State {{state}} (stopped)",
          { state: String(nowPlayingState.state) },
        );
        return;
      case "selected-no-animation":
        nowPlaying.textContent = t(
          "specialMoveList.nowPlayingSelectedNoAnim",
          "State {{state}} selected — no animation",
          { state: String(nowPlayingState.state) },
        );
    }
  }

  /** Shows the distinct "no animation" status, skipping the decode pipeline entirely. */
  function showUnavailable(): void {
    canvas.hidden = true;
    status.textContent = t(
      "specialMoveList.unavailable",
      "No animation associated with this state.",
    );
    status.className =
      "special-move-list__status special-move-list__status--unavailable";
  }

  /** Stops playback, freezing the current frame, and clears the active button's pressed state. */
  function stopPlayback(): void {
    clearTimer();
    playing = false;
    if (activeButton) {
      activeButton.removeAttribute("selected");
    }
    nowPlayingState =
      currentStateNumber !== null
        ? { kind: "stopped", state: currentStateNumber }
        : { kind: "none" };
    updateNowPlaying();
    activeButton = null;
    currentStateNumber = null;
  }

  /** Clears an unresolvable state's own selection back to full idle — there is nothing to freeze. */
  function clearSelection(): void {
    if (activeButton) {
      activeButton.removeAttribute("selected");
    }
    activeButton = null;
    currentStateNumber = null;
    canvas.hidden = true;
    previewStatusKind = "shown";
    status.textContent = "";
    status.className = "special-move-list__status";
    nowPlayingState = { kind: "none" };
    updateNowPlaying();
  }

  function triggerState(
    stateDef: StateDef,
    resolvedAnimation: Animation | null,
    button: HTMLElement,
  ): void {
    // Re-clicking the currently selected row stops it in place instead of
    // restarting it — the only "stop" affordance this section has, same as
    // item 008's own animation triggers.
    if (activeButton === button) {
      if (playing) {
        stopPlayback(); // freezes the last frame, matching item 008
      } else {
        clearSelection(); // an unresolvable selection has no frame to freeze
      }
      return;
    }

    clearTimer();
    if (activeButton && activeButton !== button) {
      activeButton.removeAttribute("selected");
    }
    activeButton = button;
    currentStateNumber = stateDef.number;
    button.setAttribute("selected", "");

    if (resolvedAnimation === null) {
      playing = false;
      currentAnimation = null;
      nowPlayingState = {
        kind: "selected-no-animation",
        state: stateDef.number,
      };
      updateNowPlaying();
      showUnavailable();
      return;
    }

    currentAnimation = resolvedAnimation;
    // One box for the whole animation: one scale, a fixed origin; fitted
    // once per animation, never per frame (item 031).
    box = composeAnimationBox(resolvedAnimation.frames, spriteByKey, {
      includeClsn: false,
      includeOrigin: true,
    });
    needsFit = true;
    currentFrameIndex = 0;
    playing = true;
    nowPlayingState = {
      kind: "playing",
      state: stateDef.number,
      animation: resolvedAnimation.number,
    };
    updateNowPlaying();
    showFrame();
    scheduleNextTick();
  }

  const triggerButtons: Array<{
    button: HTMLElement;
    label: HTMLElement;
    hint: HTMLElement | null;
    number: number;
  }> = [];

  for (const stateDefEntry of sortedStateDefs) {
    const resolvedAnimation = resolveStateAnimation(
      stateDefEntry,
      character.animations,
    );

    const item = document.createElement("li");
    item.className = "special-move-list__item";
    const button = document.createElement("wuik-list-row");
    button.className = "special-move-list__trigger";

    const label = document.createElement("span");
    label.className = "special-move-list__label";
    label.textContent = t("specialMoveList.triggerButton", "State {{number}}", {
      number: String(stateDefEntry.number),
    });
    button.appendChild(label);

    let hint: HTMLElement | null = null;
    if (resolvedAnimation === null) {
      hint = document.createElement("span");
      hint.className = "special-move-list__hint";
      hint.slot = "end";
      hint.textContent = t("specialMoveList.hintNoAnimation", "no animation");
      button.appendChild(hint);
    }
    triggerButtons.push({ button, label, hint, number: stateDefEntry.number });

    button.addEventListener("click", () =>
      triggerState(stateDefEntry, resolvedAnimation, button),
    );
    item.appendChild(button);
    list.appendChild(item);
  }

  // Live locale switching (backlog item 018): every static label, each
  // trigger button's label/hint, the "now playing" line (recomputed from
  // its own already-tracked state), and the preview status (only while
  // it's showing this module's own translatable "blank"/"loading" text)
  // retranslate in place — the active state/button selection and an
  // in-flight decode are untouched. The distinct "no animation associated"
  // status (`showUnavailable`) is re-shown directly when that's the
  // currently selected row's own state, since it isn't tracked by
  // `previewStatusKind` (it skips the decode pipeline entirely).
  currentUnsubscribeLocaleChange = onLocaleChange(() => {
    header.setAttribute(
      "heading",
      t("specialMoveList.heading", "Special moves"),
    );
    header.setAttribute(
      "description",
      t(
        "specialMoveList.description",
        "Click a state to play the animation it uses; states with no animation are marked.",
      ),
    );
    list.setAttribute("aria-label", t("specialMoveList.listLabel", "States"));
    for (const entry of triggerButtons) {
      entry.label.textContent = t(
        "specialMoveList.triggerButton",
        "State {{number}}",
        { number: String(entry.number) },
      );
      if (entry.hint) {
        entry.hint.textContent = t(
          "specialMoveList.hintNoAnimation",
          "no animation",
        );
      }
    }
    updateNowPlaying();
    if (nowPlayingState.kind === "selected-no-animation") {
      showUnavailable();
    } else if (previewStatusKind === "blank") {
      status.textContent = t(
        "specialMoveList.blankFrame",
        "Blank frame (no sprite for this frame).",
      );
    } else if (previewStatusKind === "loading") {
      status.textContent = t("specialMoveList.loading", "Loading…");
    }
  });

  return {
    pause: () => {
      if (!activeButton) return; // nothing selected: no-op
      if (playing) {
        stopPlayback();
      } else {
        clearSelection(); // an unresolvable selection has no playback to stop
      }
    },
  };
}
