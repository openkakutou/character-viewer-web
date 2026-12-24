import { onLocaleChange, t } from "../i18n/i18n.ts";
import type {
  MeasureModelExtent,
  RenderModelFrame,
} from "../model3d/model-renderer.ts";
import { createPoseStage, poseClsn } from "../model3d/pose-frame.ts";
import { setSectionHeader } from "../shell/section-header.ts";
import { STAGE_MARGIN, composeAnimationBox } from "../viewer/animation-box.ts";
import type { AnimationBox } from "../viewer/animation-box.ts";
import {
  computeNextFrameIndex,
  effectiveTickDuration,
  isBlankFrame,
} from "../viewer/animation-player.ts";
import { defaultDrawClsnOverlay } from "../viewer/animation-player.ts";
import { statesByAnimation } from "../viewer/animation-states.ts";
import { createTickClock } from "../viewer/animation-timing.ts";
import {
  type StagePlacement,
  defaultDrawStagePixels,
} from "../viewer/stage-draw.ts";
import { createViewportFit } from "../viewer/viewport-fit.ts";
// The in-game preview's animation trigger list (backlog item 008): a
// scrollable list of one button per animation number; clicking one plays it
// live in a shared preview stage immediately, replacing whatever was
// playing. Unlike the debug Animation Player (item 007), there is no
// dropdown/step/manual-loop/collision-overlay UI here — this section is
// "in-game", not "inspector" — but it reuses item 007's already-exported
// pure timing helpers (effectiveTickDuration/isBlankFrame/
// computeNextFrameIndex) and the sprite decode/draw helpers
// (defaultDrawStagePixels) rather than re-implementing them.
// See .vibe/decisions/012-in-game-preview-trigger-buttons-loop-and-stop-toggle.md
// for why a triggered animation loops continuously by default (no opt-in
// checkbox) and why the same button that started it also stops it.
import {
  type SpritePixelResult,
  type WasmBridgeOptions,
  resolveSpritePixels as defaultResolveSpritePixels,
} from "../wasm/bridge.ts";
import type {
  Animation,
  CharacterData,
  ClsnBox,
  Frame,
  Sprite,
} from "../wasm/types.ts";
import { hitDefOf, moveDataText, moveTiming } from "./move-data.ts";
import { createStageControls } from "./stage-controls.ts";

export interface AnimationTriggersOptions {
  /** Draws a 3D frame's pose into the stage canvas. Defaults to the real three.js renderer (loaded on first use); injectable for testing: jsdom has no WebGL. */
  renderModelFrame?: RenderModelFrame;
  /** Draws the hit boxes over the stage canvas. Defaults to the real canvas 2D draw; injectable for testing. */
  drawClsnOverlay?: (
    canvas: HTMLCanvasElement,
    clsn1: readonly ClsnBox[],
    clsn2: readonly ClsnBox[],
    axisX: number,
    axisY: number,
    scale?: number,
  ) => void;
  /** Measures what the poses of an animation cover, to frame the stage on it. Defaults to the real three.js measure; injectable for testing. */
  measureModelExtent?: MeasureModelExtent;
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
 * Returned by `renderAnimationTriggers` so the workspace shell (item 020's
 * auto-pause-on-navigate-away convention) can stop playback from outside
 * without a full re-render, same shape as `AnimationPlayerHandle.pause()`.
 */
export interface AnimationTriggersHandle {
  /** Stops playback at the current frame, a no-op if nothing is playing. */
  pause(): void;
  /** The palette (an `.act` file's bytes, or `null` for each sprite's own) the frames decoded from now on are drawn with. */
  setPaletteOverride(overridePaletteBytes: Uint8Array | null): void;
  /** The palette slot (counting from 1) a 3D character's model is drawn in: its `palN` material variant. */
  setPaletteSlot(slot: number): void;
}

const noopHandle: AnimationTriggersHandle = {
  pause() {},
  setPaletteOverride() {},
  setPaletteSlot() {},
};

/**
 * `renderAnimationTriggers` is only ever really invoked once per session,
 * but tests call it repeatedly — torn down at the top of every call, before
 * a fresh one is made, so a locale-change subscription from a previous call
 * never accumulates or fires against content no longer on the page. See
 * .vibe/decisions/019-i18n-integration-approach.md.
 */
let currentUnsubscribeLocaleChange: (() => void) | undefined;
/** Same shape, for the stage viewport's size watcher. */
let currentDestroyViewportFit: (() => void) | undefined;

/**
 * Renders the in-game preview's animation trigger list into `root`,
 * replacing its previous content (and any in-flight playback/decode state)
 * entirely. `character === null` or `sffBytes === null` (nothing loaded
 * yet) renders nothing, mirroring the sprite browser's and animation
 * player's own convention.
 */
export function renderAnimationTriggers(
  root: HTMLElement,
  character: CharacterData | null,
  sffBytes: Uint8Array | null,
  options: AnimationTriggersOptions = {},
): AnimationTriggersHandle {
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

  let activeOverride: Uint8Array | null = null;
  let paletteSlot = 1;
  const resolvePixels =
    options.resolveSpritePixels ?? defaultResolveSpritePixels;
  const drawPixels = options.drawPixels ?? defaultDrawStagePixels;

  const panel = document.createElement("div");
  panel.className = "animation-triggers";

  const header = document.createElement("wuik-section-header");
  header.className = "animation-triggers__header";
  setSectionHeader(
    header,
    t("animationTriggers.heading", "In-game preview"),
    t(
      "animationTriggers.description",
      "Click an animation to play it in a loop, click it again to stop.",
    ),
  );
  panel.appendChild(header);

  if (character.animations.length === 0) {
    const empty = document.createElement("wuik-empty-state");
    empty.className = "animation-triggers__empty";
    empty.setAttribute(
      "heading",
      t("animationTriggers.emptyHeading", "No animation"),
    );
    empty.textContent = t("animationTriggers.empty", "No animations found.");
    panel.appendChild(empty);
    root.appendChild(panel);
    return noopHandle;
  }

  const sortedAnimations = [...character.animations].sort(
    (a, b) => a.number - b.number,
  );

  const body = document.createElement("div");
  body.className = "animation-triggers__body";

  const list = document.createElement("ul");
  list.className = "animation-triggers__list";
  list.setAttribute(
    "aria-label",
    t("animationTriggers.listLabel", "Animations"),
  );

  const preview = document.createElement("wuik-panel");
  preview.className = "animation-triggers__preview";

  const nowPlaying = document.createElement("p");
  nowPlaying.className = "animation-triggers__now-playing";
  nowPlaying.textContent = t(
    "animationTriggers.nowPlayingNone",
    "No animation selected.",
  );

  // What to check a move frame by frame: the hit boxes, Step, the frame
  // counted, and its timing and damage read from its animation and HitDef.
  const drawClsnOverlay = options.drawClsnOverlay ?? defaultDrawClsnOverlay;
  const controls = createStageControls();
  const moveData = document.createElement("p");
  moveData.className = "animation-triggers__move-data";
  moveData.hidden = true;
  const statesOfAnimation = statesByAnimation(character.stateDefs);
  const stage = document.createElement("wuik-viewport");
  const poseStage = createPoseStage({
    character,
    stage,
    render: options.renderModelFrame,
    measure: options.measureModelExtent,
  });
  stage.className = "animation-triggers__stage";
  const canvas = document.createElement("canvas");
  canvas.className = "animation-triggers__canvas";
  canvas.hidden = true;
  stage.appendChild(canvas);
  const viewportFit = createViewportFit(stage);
  currentDestroyViewportFit = viewportFit.destroy;

  const status = document.createElement("p");
  status.className = "animation-triggers__status";

  preview.append(nowPlaying, moveData, controls.element, stage, status);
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
  let playing = false;
  let showClsn = false;
  const tickClock = createTickClock();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let activeButton: HTMLElement | null = null;
  // Guards against a slower, superseded decode overwriting a newer
  // animation's preview — same pattern as the sprite browser and animation
  // player.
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
  // left untouched.
  let previewStatusKind: "blank" | "loading" | "error" | "shown" = "shown";

  function showDecodeError(token: number, message: string): void {
    if (token !== selectionToken) return; // superseded by a later trigger
    canvas.hidden = true;
    previewStatusKind = "error";
    status.textContent = message;
    status.className =
      "animation-triggers__status animation-triggers__status--error";
  }

  /** A 3D frame: the model drawn in the pose. */
  function showPoseFrame(frame: Frame, token: number): void {
    if (canvas.hidden) {
      previewStatusKind = "loading";
      status.textContent = t("animationTriggers.loading", "Loading…");
      status.className = "animation-triggers__status";
    }
    poseStage
      .draw(canvas, frame, {
        facing: 1,
        paletteSlot,
        includeClsn: showClsn,
        isCurrent: () => token === selectionToken,
      })
      .then((drawn) => {
        if (token !== selectionToken) return; // superseded by a later trigger
        canvas.hidden = false;
        if (needsFit) {
          needsFit = false;
          viewportFit.fit();
        }
        previewStatusKind = "shown";
        status.textContent = "";
        status.className = "animation-triggers__status";
        if (showClsn) {
          const boxes = poseClsn(frame, 1);
          drawClsnOverlay(
            canvas,
            boxes.clsn1,
            boxes.clsn2,
            drawn.originX,
            drawn.originY,
            drawn.scale,
          );
        }
      })
      .catch((err: unknown) => {
        showDecodeError(
          token,
          err instanceof Error ? err.message : String(err),
        );
      });
  }

  function showFrame(): void {
    const frame = currentFrame();
    if (!frame) return;
    const token = ++selectionToken;
    controls.setFrame(currentFrameIndex, currentAnimation?.frames.length ?? 0);

    if (frame.pose !== undefined) {
      showPoseFrame(frame, token);
      return;
    }
    delete canvas.dataset.model;

    if (isBlankFrame(frame)) {
      canvas.hidden = true;
      previewStatusKind = "blank";
      status.textContent = t(
        "animationTriggers.blankFrame",
        "Blank frame (no sprite for this frame).",
      );
      status.className =
        "animation-triggers__status animation-triggers__status--blank";
      return;
    }

    // The frame already on screen stays until the next one is drawn, so
    // playback does not blink; "Loading…" is only for a stage showing
    // nothing yet.
    if (canvas.hidden) {
      previewStatusKind = "loading";
      status.textContent = t("animationTriggers.loading", "Loading…");
      status.className = "animation-triggers__status";
    }

    resolvePixels(
      sffBytesNonNull,
      [[frame.group, frame.image]],
      activeOverride,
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
        status.className = "animation-triggers__status";
        if (showClsn && box !== null && placement !== null) {
          // Hit boxes hang from the fixed axis, not from the frame's sprite.
          drawClsnOverlay(
            canvas,
            frame.clsn1,
            frame.clsn2,
            box.originX,
            box.originY,
          );
        }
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

  function scheduleNextTick(fromTimer = false): void {
    clearTimer();
    if (!fromTimer) tickClock.reset();
    const frame = currentFrame();
    if (!frame || !currentAnimation) return;
    const animation = currentAnimation;
    const ticks = effectiveTickDuration(frame);
    timer = setTimeout(() => {
      // Always loops: an in-game animation keeps playing until another one
      // is triggered or playback is stopped, unlike the debug player's
      // opt-in loop checkbox (see the ADR above).
      const next = computeNextFrameIndex(
        currentFrameIndex,
        animation.frames.length,
        animation.loopStart,
        true,
      );
      if (next === null) return; // a 0-frame animation; nothing to advance to
      currentFrameIndex = next;
      showFrame();
      scheduleNextTick(true);
    }, tickClock.delay(ticks));
  }

  /** Recomputes `nowPlaying`'s text from the current `playing`/`currentAnimation`
   * state — used both after a state transition and to retranslate it in
   * place on a locale change. */
  function updateNowPlaying(): void {
    if (playing && currentAnimation) {
      nowPlaying.textContent = t(
        "animationTriggers.nowPlayingPlaying",
        "Now playing: Animation {{number}}",
        { number: String(currentAnimation.number) },
      );
    } else if (currentAnimation) {
      nowPlaying.textContent = t(
        "animationTriggers.nowPlayingStopped",
        "Animation {{number}} (stopped)",
        { number: String(currentAnimation.number) },
      );
    } else {
      nowPlaying.textContent = t(
        "animationTriggers.nowPlayingNone",
        "No animation selected.",
      );
    }
  }

  /** Stops playback, freezing the current frame, and clears the active button's pressed state. */
  function stopPlayback(): void {
    clearTimer();
    playing = false;
    controls.setSteppable(currentAnimation !== null);
    activeButton?.removeAttribute("selected");
    updateNowPlaying();
  }

  /** The timing of the animation, computed, and the damage and flags of the first state that plays it, read. */
  function paintMoveData(animation: Animation): void {
    const number = statesOfAnimation.get(animation.number)?.[0];
    const stateDef = character?.stateDefs.find((s) => s.number === number);
    const text = moveDataText(moveTiming(animation), hitDefOf(stateDef));
    moveData.hidden = text === null;
    moveData.textContent = text ?? "";
  }

  controls.onCollisionChange((shown) => {
    showClsn = shown;
    if (currentAnimation === null) return;
    box = composeAnimationBox(currentAnimation.frames, spriteByKey, {
      includeClsn: showClsn,
      includeOrigin: true,
      margin: STAGE_MARGIN,
    });
    needsFit = true;
    showFrame();
  });
  controls.onStep(() => {
    if (playing || currentAnimation === null) return;
    const next = computeNextFrameIndex(
      currentFrameIndex,
      currentAnimation.frames.length,
      currentAnimation.loopStart,
      true,
    );
    if (next === null) return;
    currentFrameIndex = next;
    showFrame();
  });

  function triggerAnimation(animation: Animation, button: HTMLElement): void {
    // Re-clicking the animation that is currently playing stops it in
    // place instead of restarting it — the only "stop" affordance this
    // section has, since there is no separate pause control (see the ADR).
    if (playing && activeButton === button) {
      stopPlayback();
      return;
    }

    clearTimer();
    if (activeButton !== button) {
      activeButton?.removeAttribute("selected");
    }
    currentAnimation = animation;
    poseStage.setFrames(animation.frames);
    // One box for the whole animation: one scale, a fixed origin; fitted
    // once per animation, never per frame (item 031).
    box = composeAnimationBox(animation.frames, spriteByKey, {
      includeClsn: showClsn,
      includeOrigin: true,
      margin: STAGE_MARGIN,
    });
    needsFit = true;
    currentFrameIndex = 0;
    playing = true;
    controls.setSteppable(false);
    paintMoveData(animation);
    activeButton = button;
    button.setAttribute("selected", "");
    updateNowPlaying();
    showFrame();
    scheduleNextTick();
  }

  const triggerButtons: Array<{ button: HTMLElement; number: number }> = [];

  for (const animation of sortedAnimations) {
    const item = document.createElement("li");
    item.className = "animation-triggers__item";
    const button = document.createElement("wuik-list-row");
    button.className = "animation-triggers__trigger";
    button.textContent = t(
      "animationTriggers.triggerButton",
      "Animation {{number}}",
      {
        number: String(animation.number),
      },
    );
    button.addEventListener("click", () => triggerAnimation(animation, button));
    triggerButtons.push({ button, number: animation.number });
    item.appendChild(button);
    list.appendChild(item);
  }

  // Live locale switching (backlog item 018): every static label, each
  // trigger button's text, the "now playing" line (recomputed from its own
  // already-tracked state), and the preview status (only while it's showing
  // this module's own translatable "blank"/"loading" text) retranslate in
  // place — the active animation/button selection and an in-flight decode
  // are untouched.
  currentUnsubscribeLocaleChange = onLocaleChange(() => {
    if (currentAnimation !== null) paintMoveData(currentAnimation);
    setSectionHeader(
      header,
      t("animationTriggers.heading", "In-game preview"),
      t(
        "animationTriggers.description",
        "Click an animation to play it in a loop, click it again to stop.",
      ),
    );
    list.setAttribute(
      "aria-label",
      t("animationTriggers.listLabel", "Animations"),
    );
    for (const entry of triggerButtons) {
      entry.button.textContent = t(
        "animationTriggers.triggerButton",
        "Animation {{number}}",
        { number: String(entry.number) },
      );
    }
    updateNowPlaying();
    if (previewStatusKind === "blank") {
      status.textContent = t(
        "animationTriggers.blankFrame",
        "Blank frame (no sprite for this frame).",
      );
    } else if (previewStatusKind === "loading") {
      status.textContent = t("animationTriggers.loading", "Loading…");
    }
  });

  return {
    pause: stopPlayback,
    setPaletteOverride(overridePaletteBytes) {
      activeOverride = overridePaletteBytes;
    },
    setPaletteSlot(slot) {
      paletteSlot = slot;
    },
  };
}
