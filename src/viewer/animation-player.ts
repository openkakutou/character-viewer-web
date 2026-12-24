import {
  type GifExportControlsOptions,
  renderGifExportControls,
} from "../export/gif-export.ts";
import { onLocaleChange, t } from "../i18n/i18n.ts";
import type { Facing } from "../model3d/model-pose.ts";
import type {
  MeasureModelExtent,
  RenderModelFrame,
} from "../model3d/model-renderer.ts";
import { createPoseStage, poseClsn } from "../model3d/pose-frame.ts";
import { createInfoTooltip } from "../preferences/info-tooltip.ts";
import {
  LINK_SLOT,
  type SectionNavigation,
  createLink,
  sentenceWithLinks,
} from "../shell/navigation.ts";
// The animation player (backlog item 007): plays a loaded character's
// animations back frame by frame, using each frame's resolved sprite image
// (decoded on demand through the same WASM bridge call the sprite browser
// uses — item 005) and its `time` field for per-frame timing, with an
// optional overlay of each frame's collision boxes (Clsn1/Clsn2). Timing,
// looping, blank-frame, and collision-overlay rules not specified anywhere
// upstream are documented in
// .vibe/decisions/009-animation-player-timing-looping-and-collision-overlay-design.md.
import { setSectionHeader } from "../shell/section-header.ts";
import {
  type SoundEffects,
  createCuePlayer,
  planSoundCues,
} from "../sounds/sound-cues.ts";
import { createSoundsSwitch } from "../sounds/sounds-switch.ts";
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
  StateDef,
} from "../wasm/types.ts";
import { STAGE_MARGIN, composeAnimationBox } from "./animation-box.ts";
import type { AnimationBox } from "./animation-box.ts";
import { createAnimationList } from "./animation-list.ts";
import { statesByAnimation } from "./animation-states.ts";
import {
  MS_PER_TICK,
  createTickClock,
  effectiveTickDuration,
  isBlankFrame,
} from "./animation-timing.ts";
import {
  type OnionLayer,
  type StagePlacement,
  defaultDrawOnion,
  defaultDrawStagePixels,
} from "./stage-draw.ts";
import { createViewportFit } from "./viewport-fit.ts";

// Re-exported so every existing import site (game-mode/*, this file's own
// tests) keeps working unchanged — see animation-timing.ts's own header for
// why these moved out of this file.
export { MS_PER_TICK, effectiveTickDuration, isBlankFrame };

/**
 * Clamps `loopStart` into a valid frame index for `framesLength`, defaulting
 * to 0 for an out-of-range or negative value (malformed/partial WASM data)
 * instead of producing an invalid index.
 */
export function clampLoopStart(
  loopStart: number,
  framesLength: number,
): number {
  if (framesLength <= 0) return 0;
  if (loopStart < 0 || loopStart >= framesLength) return 0;
  return loopStart;
}

/**
 * The next frame index after `currentIndex`, or `null` if playback/stepping
 * should stop there (the last frame, not looping). Reaching the end while
 * looping wraps back to `loopStart` (clamped).
 */
export function computeNextFrameIndex(
  currentIndex: number,
  framesLength: number,
  loopStart: number,
  looping: boolean,
): number | null {
  if (currentIndex + 1 < framesLength) return currentIndex + 1;
  if (!looping) return null;
  return clampLoopStart(loopStart, framesLength);
}

export interface ClsnRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A collision box's on-canvas rectangle, in the same top-left-origin, y-down
 * pixel space as the sprite image itself, offset by the sprite's axis
 * (pivot) point — see the ADR above for why this coordinate system was
 * chosen.
 */
export function computeClsnRect(
  box: ClsnBox,
  axisX: number,
  axisY: number,
  scale = 1,
): ClsnRect {
  return {
    x: axisX + box.left * scale,
    y: axisY + box.top * scale,
    width: (box.right - box.left) * scale,
    height: (box.bottom - box.top) * scale,
  };
}

/** Attack boxes (Clsn1): solid stroke. Vulnerability boxes (Clsn2): dashed — distinguished by shape, not just hue, for colorblind accessibility (see the ADR above). */
const CLSN1_STYLE = {
  stroke: "rgba(255, 64, 64, 0.95)",
  fill: "rgba(255, 64, 64, 0.25)",
  dash: [] as number[],
};
const CLSN2_STYLE = {
  stroke: "rgba(80, 170, 255, 0.95)",
  fill: "rgba(80, 170, 255, 0.2)",
  dash: [4, 3] as number[],
};

function drawClsnBoxes(
  ctx: CanvasRenderingContext2D,
  boxes: readonly ClsnBox[],
  axisX: number,
  axisY: number,
  style: { stroke: string; fill: string; dash: number[] },
  scale: number,
): void {
  ctx.save();
  ctx.setLineDash(style.dash.map((length) => length * scale));
  ctx.lineWidth = scale;
  ctx.strokeStyle = style.stroke;
  ctx.fillStyle = style.fill;
  for (const box of boxes) {
    const rect = computeClsnRect(box, axisX, axisY, scale);
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
  }
  ctx.restore();
}

/**
 * Draws the collision box overlay onto `canvas`, on top of whatever was
 * last drawn there — the real, browser-only implementation (jsdom does not
 * implement `HTMLCanvasElement.getContext("2d")` at all, so tests inject a
 * stub instead, same as `drawPixels`). Vulnerability boxes (Clsn2) are drawn
 * before attack boxes (Clsn1) so overlapping attack boxes stay visible on
 * top (see the ADR above).
 */
export function defaultDrawClsnOverlay(
  canvas: HTMLCanvasElement,
  clsn1: readonly ClsnBox[],
  clsn2: readonly ClsnBox[],
  axisX: number,
  axisY: number,
  scale = 1,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  drawClsnBoxes(ctx, clsn2, axisX, axisY, CLSN2_STYLE, scale);
  drawClsnBoxes(ctx, clsn1, axisX, axisY, CLSN1_STYLE, scale);
}

export interface AnimationPlayerOptions {
  /** Draws a 3D frame's pose into the stage canvas. Defaults to the real three.js renderer (loaded on first use); injectable for testing: jsdom has no WebGL. */
  renderModelFrame?: RenderModelFrame;
  /** Draws the frames beside the one shown behind it (onion skin). Defaults to the real canvas 2D draw; injectable for testing. */
  drawOnion?: (
    canvas: HTMLCanvasElement,
    layers: readonly OnionLayer[],
  ) => void;
  /** Shows the source of the states named (the shell's popup); absent, there is no "See the source" button. */
  showStateSource?: (states: number[]) => void;
  /** Shows the lines of an action of the `.air`, pointing at a frame (from 0). */
  showAnimationSource?: (animation: number, frame: number) => void;
  /** Measures what the poses of an action cover, to frame the stage on it. Defaults to the real three.js measure; injectable for testing. */
  measureModelExtent?: MeasureModelExtent;
  /** Plays a sound of the character when the switch is on; absent, there is no switch. */
  soundEffects?: SoundEffects;
  /** How a name in this section opens what it names in another; absent, the names stay plain text. */
  navigation?: SectionNavigation;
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
  /** Draws the collision box overlay onto the preview canvas. Defaults to the real canvas 2D draw; injectable for testing. */
  drawClsnOverlay?: (
    canvas: HTMLCanvasElement,
    clsn1: readonly ClsnBox[],
    clsn2: readonly ClsnBox[],
    axisX: number,
    axisY: number,
    /** Canvas pixels per character unit; 1 for a sprite. */
    scale?: number,
  ) => void;
  /** Encodes an Animation to GIF bytes (item 014's "Export GIF"/"Export Stand"). Defaults to the real gifenc-based encoder; injectable for testing. */
  encodeAnimationGif?: GifExportControlsOptions["encodeAnimationGif"];
  /** Saves the encoded GIF bytes as a downloaded file. Defaults to a real Blob + anchor-click download; injectable for testing (jsdom has no `URL.createObjectURL`). */
  triggerDownload?: GifExportControlsOptions["triggerDownload"];
}

/** Returned by `renderAnimationPlayer` so a caller (the palette picker, or the workspace shell) can drive it without a full re-render, preserving playback position/state. */
export interface AnimationPlayerHandle {
  /** Re-resolves the current frame with `overridePaletteBytes`, and applies it to every future frame resolve until changed again. */
  setPaletteOverride(overridePaletteBytes: Uint8Array | null): void;
  /** The palette slot (counting from 1) a 3D character's model is drawn in: its `palN` material variant. */
  setPaletteSlot(slot: number): void;
  /**
   * Stops playback at the current frame, same as pressing Pause — a no-op
   * if playback isn't running. Used by the workspace shell (backlog item
   * 020) to auto-pause when the Animation section is navigated away from,
   * so a self-rescheduling timer doesn't keep decoding frames for a canvas
   * nobody is looking at, and the section resumes exactly where it was left
   * rather than auto-playing again on return.
   */
  pause(): void;
  /** Whether the character has this animation. */
  hasAnimation(number: number): boolean;
  /** Chooses an animation named in another section and puts it in sight; false if there is none. */
  showAnimation(number: number): boolean;
}

const noopHandle: AnimationPlayerHandle = {
  setPaletteOverride() {},
  setPaletteSlot() {},
  pause() {},
  hasAnimation: () => false,
  showAnimation: () => false,
};

/**
 * `renderAnimationPlayer` is only ever really invoked once per session, but
 * tests call it repeatedly — torn down at the top of every call, before a
 * fresh one is made, so a locale-change subscription from a previous call
 * never accumulates or fires against content no longer on the page. See
 * .vibe/decisions/019-i18n-integration-approach.md.
 */
let currentUnsubscribeLocaleChange: (() => void) | undefined;
/** Same shape, for the stage viewport's size watcher. */
let currentDestroyViewportFit: (() => void) | undefined;
/** Same "torn down at top of every call" shape, for the beginner-mode tooltip's own subscription (backlog item 022). */
let currentDestroyClsnTooltip: (() => void) | undefined;

/**
 * Renders the animation player into `root`, replacing its previous content
 * (and any in-flight playback/decode state) entirely. `character === null`
 * or `sffBytes === null` (nothing loaded yet) renders nothing, mirroring the
 * sprite browser's own convention.
 */
export function renderAnimationPlayer(
  root: HTMLElement,
  character: CharacterData | null,
  sffBytes: Uint8Array | null,
  options: AnimationPlayerOptions = {},
): AnimationPlayerHandle {
  currentUnsubscribeLocaleChange?.();
  currentUnsubscribeLocaleChange = undefined;
  currentDestroyClsnTooltip?.();
  currentDestroyClsnTooltip = undefined;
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
  const drawClsnOverlay = options.drawClsnOverlay ?? defaultDrawClsnOverlay;
  const drawOnion = options.drawOnion ?? defaultDrawOnion;

  const spriteByKey = new Map<string, Sprite>();
  for (const group of character.sprites) {
    for (const sprite of group.sprites) {
      spriteByKey.set(`${sprite.group},${sprite.image}`, sprite);
    }
  }

  const panel = document.createElement("div");
  panel.className = "animation-player";

  const header = document.createElement("wuik-section-header");
  header.className = "animation-player__header";
  setSectionHeader(
    header,
    t("animationPlayer.heading", "Animation"),
    t(
      "animationPlayer.description",
      "Play, step and loop any animation frame by frame, with its collision boxes.",
    ),
  );
  panel.appendChild(header);

  if (character.animations.length === 0) {
    const empty = document.createElement("wuik-empty-state");
    empty.className = "animation-player__empty";
    empty.setAttribute(
      "heading",
      t("animationPlayer.emptyHeading", "No animation"),
    );
    empty.textContent = t("animationPlayer.empty", "No animations found.");
    panel.appendChild(empty);
    root.appendChild(panel);
    return noopHandle;
  }

  const sortedAnimations = [...character.animations].sort(
    (a, b) => a.number - b.number,
  );

  const workbench = document.createElement("wuik-panel");
  workbench.className = "animation-player__workbench";

  const controls = document.createElement("div");
  controls.className = "animation-player__controls";

  // The list's own selection callback needs `selectAnimation`, declared
  // further down (a function declaration, so already available here).
  const animationList = createAnimationList({
    animations: sortedAnimations,
    stateDefs: character.stateDefs,
    selected: sortedAnimations[0].number,
    onSelect: (number) => {
      const animation = sortedAnimations.find((a) => a.number === number);
      if (animation) selectAnimation(animation);
    },
  });
  animationList.element.classList.add("animation-player__list");

  const playPauseButton = document.createElement("wuik-button");
  playPauseButton.className = "animation-player__play-pause";
  // Labelled before it is attached: the kit warns about a button that
  // connects with no content (`updatePlayPauseButton` keeps it up to date).
  playPauseButton.textContent = t("animationPlayer.play", "Play");

  const stepButton = document.createElement("wuik-button");
  stepButton.setAttribute("variant", "secondary");
  stepButton.className = "animation-player__step";
  stepButton.textContent = t("animationPlayer.stepButton", "Step");
  stepButton.title = t(
    "animationPlayer.stepButtonTitle",
    "Step to the next frame (pause playback to enable)",
  );

  const loopWrapper = document.createElement("div");
  loopWrapper.className = "animation-player__toggle";
  const loopSwitch = document.createElement("wuik-switch");
  loopSwitch.className = "animation-player__loop";
  loopSwitch.setAttribute("label", t("animationPlayer.loopLabel", "Loop"));
  loopWrapper.appendChild(loopSwitch);

  // Onion skin: the frame before and the frame after, faint, behind the one
  // shown. Off to begin with; for sprites only (a 3D pose is drawn by its model).
  const onionWrapper = document.createElement("div");
  onionWrapper.className = "animation-player__toggle";
  const onionSwitch = document.createElement("wuik-switch");
  onionSwitch.className = "animation-player__onion";
  onionSwitch.setAttribute(
    "label",
    t("animationPlayer.onionLabel", "Onion skin"),
  );
  onionWrapper.appendChild(onionSwitch);

  const collisionWrapper = document.createElement("div");
  collisionWrapper.className = "animation-player__toggle";
  const collisionSwitch = document.createElement("wuik-switch");
  collisionSwitch.className = "animation-player__collision";
  collisionSwitch.setAttribute(
    "label",
    t("animationPlayer.collisionLabel", "Show collision boxes"),
  );
  // Beginner-mode tooltip (backlog item 022): explains Clsn1/Clsn2.
  const clsnTooltip = createInfoTooltip(
    t(
      "animationPlayer.tooltipClsnText",
      "Attack (red) and vulnerability (blue) collision boxes for the current frame.",
    ),
    t("animationPlayer.tooltipClsnLabel", "What are collision boxes?"),
  );
  currentDestroyClsnTooltip = clsnTooltip.destroy;
  collisionWrapper.append(collisionSwitch, clsnTooltip.element);

  const frameCounter = document.createElement("p");
  frameCounter.className = "animation-player__frame-counter";

  // The sounds of the states that play the animation, at their frame or tick.
  const soundsSwitch = createSoundsSwitch();
  const effects = options.soundEffects;
  const soundsAvailable = (): boolean =>
    effects !== undefined && (effects.hasSounds?.() ?? true);
  soundsSwitch.setAvailable(soundsAvailable());
  const cues = createCuePlayer(
    options.soundEffects ?? { play() {} },
    MS_PER_TICK,
  );
  soundsSwitch.onChange((on) => cues.setEnabled(on));

  // A 3D character's body turns around instead of being mirrored: a switch
  // shows it facing left, with its collision boxes mirrored the same way.
  const facingSwitch = document.createElement("wuik-switch");
  facingSwitch.className = "animation-player__facing";
  facingSwitch.setAttribute(
    "label",
    t("animationPlayer.facingLabel", "Facing left"),
  );
  const facingWrapper = document.createElement("div");
  facingWrapper.className = "animation-player__toggle";
  facingWrapper.appendChild(facingSwitch);

  controls.append(playPauseButton, stepButton, loopWrapper, collisionWrapper);
  if (character.model3d !== undefined) controls.append(facingWrapper);
  else controls.append(onionWrapper);

  const stage = document.createElement("wuik-viewport");
  stage.className = "animation-player__stage";
  const poseStage = createPoseStage({
    character,
    stage,
    render: options.renderModelFrame,
    measure: options.measureModelExtent,
  });
  const canvas = document.createElement("canvas");
  canvas.className = "animation-player__canvas";
  canvas.hidden = true; // until a first frame is drawn
  stage.appendChild(canvas);
  const viewportFit = createViewportFit(stage);
  currentDestroyViewportFit = viewportFit.destroy;

  const status = document.createElement("p");
  status.className = "animation-player__preview-status";

  // The GIF exports are this section's main actions: they sit in the
  // header's actions slot, on the line of the title; their status line only
  // takes room when it has something to say.
  const exportRow = document.createElement("div");
  exportRow.className = "animation-player__export";
  exportRow.slot = "actions";
  header.appendChild(exportRow);

  const main = document.createElement("div");
  main.className = "animation-player__main";
  // What the animation and the frame shown are, named in other sections.
  const refs = document.createElement("div");
  refs.className = "animation-player__refs";
  const statesRef = document.createElement("span");
  statesRef.className = "animation-player__states";
  const spriteRef = document.createElement("span");
  spriteRef.className = "animation-player__sprite";
  const showAnimationSource = options.showAnimationSource;
  const animationSource = document.createElement("wuik-button");
  animationSource.className = "animation-player__animation-source";
  animationSource.setAttribute("variant", "ghost");
  animationSource.textContent = t(
    "stateSource.buttonAnimation",
    "See the source of the animation",
  );
  animationSource.addEventListener("click", () => {
    showAnimationSource?.(currentAnimation.number, currentFrameIndex);
  });
  refs.append(statesRef, " ", spriteRef);
  if (showAnimationSource !== undefined) refs.append(" ", animationSource);
  refs.append(soundsSwitch.element, frameCounter);
  main.append(controls, refs, stage, status);
  workbench.append(animationList.element, main);
  panel.appendChild(workbench);
  root.appendChild(panel);

  let currentAnimation: Animation = sortedAnimations[0];
  poseStage.setFrames(currentAnimation.frames);
  // One box for the whole animation, so the character keeps one scale and
  // stands on a fixed origin whatever each frame's sprite size or offset
  // (item 031). Recomputed when the animation changes or the collision
  // boxes are shown or hidden, never per frame; the viewport is fitted
  // only then, so a zoom made by hand survives frame changes.
  let box: AnimationBox;
  let needsFit = true;
  function rebuildBox(): void {
    box = composeAnimationBox(currentAnimation.frames, spriteByKey, {
      includeClsn: showClsn,
      includeOrigin: true,
      margin: STAGE_MARGIN,
    });
    needsFit = true;
  }
  let currentFrameIndex = 0;
  let playing = false;
  let looping = false;
  let showClsn = false;
  let facing: Facing = 1;
  let showOnion = false;
  let lastPoseSize = "";
  let paletteSlot = 1;
  const tickClock = createTickClock();
  let timer: ReturnType<typeof setTimeout> | null = null;
  rebuildBox();
  // Guards against a slower, superseded decode overwriting a newer frame's
  // preview — same pattern as the sprite browser's own selectionToken.
  let selectionToken = 0;
  // The palette picker's active override, if any — see setPaletteOverride
  // below, which reuses showFrame() (already the "refresh what's currently
  // displayed" entry point the collision-overlay toggle relies on) to
  // apply a palette change without disturbing playback state.
  let activeOverride: Uint8Array | null = null;

  renderGifExportControls(
    exportRow,
    character,
    sffBytesNonNull,
    () => currentAnimation,
    () => activeOverride,
    {
      resolveSpritePixels: options.resolveSpritePixels,
      bridgeOptions: options.bridgeOptions,
      encodeAnimationGif: options.encodeAnimationGif,
      triggerDownload: options.triggerDownload,
    },
  );

  function currentFrame(): Frame {
    return currentAnimation.frames[currentFrameIndex];
  }

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function updatePlayPauseButton(): void {
    playPauseButton.textContent = playing
      ? t("animationPlayer.pause", "Pause")
      : t("animationPlayer.play", "Play");
    playPauseButton.toggleAttribute("pressed", playing);
    stepButton.toggleAttribute("disabled", playing);
  }

  const allStates = character.stateDefs;
  const statesOfAnimation = statesByAnimation(allStates);
  planCuesFor(currentAnimation);
  let statesRefKey = "";
  let spriteRefKey = "";

  /** The states that play the animation and the sprite of the frame, each a link when something is behind it. */
  function paintRefs(): void {
    const states = statesOfAnimation.get(currentAnimation.number) ?? [];
    const statesKey = `${currentAnimation.number}`;
    if (statesKey !== statesRefKey) {
      statesRefKey = statesKey;
      statesRef.replaceChildren();
      if (states.length === 0) {
        statesRef.textContent = t(
          "animationPlayer.noState",
          "No state plays this animation.",
        );
      } else {
        const names = states.map((state) =>
          createLink(
            options.navigation,
            { section: "commands", state },
            String(state),
            `animation:state:${state}`,
          ),
        );
        const sentence =
          states.length === 1
            ? t("animationPlayer.statesOne", "Played by state {{states}}.", {
                states: LINK_SLOT,
              })
            : t("animationPlayer.statesMany", "Played by states {{states}}.", {
                states: LINK_SLOT,
              });
        statesRef.append(sentenceWithLinks(sentence, names, ", "));
        const show = options.showStateSource;
        if (show !== undefined) {
          const source = document.createElement("wuik-button");
          source.className = "animation-player__source";
          source.setAttribute("variant", "ghost");
          source.textContent = t("stateSource.button", "See the source");
          source.addEventListener("click", () => show([...states]));
          statesRef.append(" ", source);
        }
      }
    }

    const frame = currentAnimation.frames[currentFrameIndex];
    const sprite =
      frame === undefined || isBlankFrame(frame)
        ? undefined
        : spriteByKey.get(`${frame.group},${frame.image}`);
    const key = frame === undefined ? "" : `${frame.group},${frame.image}`;
    const nextSpriteKey = sprite === undefined ? `none:${key}` : key;
    if (nextSpriteKey === spriteRefKey) return;
    spriteRefKey = nextSpriteKey;
    spriteRef.replaceChildren();
    if (frame === undefined || isBlankFrame(frame)) return;
    const name = createLink(
      options.navigation,
      { section: "sprites", group: frame.group, image: frame.image },
      `${frame.group}, ${frame.image}`,
      "animation:sprite",
    );
    spriteRef.append(
      sentenceWithLinks(
        t("animationPlayer.spriteOf", "Sprite of this frame: {{sprite}}", {
          sprite: LINK_SLOT,
        }),
        [name],
        ", ",
      ),
    );
  }

  function repaintRefs(): void {
    statesRefKey = "";
    spriteRefKey = "";
    paintRefs();
  }

  function updateFrameCounter(): void {
    paintRefs();
    frameCounter.textContent = t(
      "animationPlayer.frameCounter",
      "Frame {{current}} / {{total}}",
      {
        current: String(currentFrameIndex + 1),
        total: String(currentAnimation.frames.length),
      },
    );
  }

  // Whether `status` is currently showing one of this module's own
  // translatable texts ("blank"/"loading") — retranslated on a locale
  // change; a raw WASM/bridge decode error or the empty "shown" state is
  // left untouched.
  let previewStatusKind: "blank" | "loading" | "error" | "shown" = "shown";
  /** The sprite a frame names and the sheet lacks, when the status says so in the app's own words. */
  let missingSprite: { group: number; image: number } | null = null;

  function missingSpriteText(group: number, image: number): string {
    return t(
      "animationPlayer.spriteMissing",
      "This frame names sprite {{group}}, {{image}}, which the sprite sheet does not have.",
      { group: String(group), image: String(image) },
    );
  }

  function showDecodeError(token: number, message: string): void {
    if (token !== selectionToken) return; // superseded by a later frame
    canvas.hidden = true;
    previewStatusKind = "error";
    const lacking =
      /^sprite not found: no sprite at group (\d+), image (\d+)/.exec(message);
    if (lacking === null) {
      missingSprite = null;
      status.textContent = message;
    } else {
      missingSprite = { group: Number(lacking[1]), image: Number(lacking[2]) };
      status.textContent = missingSpriteText(
        missingSprite.group,
        missingSprite.image,
      );
    }
    status.className =
      "animation-player__preview-status animation-player__preview-status--error";
  }

  /** A 3D frame: the model drawn in the pose, the boxes over it. */
  function showPoseFrame(frame: Frame, token: number): void {
    if (canvas.hidden) {
      previewStatusKind = "loading";
      status.textContent = t("animationPlayer.loading", "Loading…");
      status.className = "animation-player__preview-status";
    }
    poseStage
      .draw(canvas, frame, {
        facing,
        paletteSlot,
        includeClsn: showClsn,
        isCurrent: () => token === selectionToken,
      })
      .then((drawn) => {
        if (token !== selectionToken) return; // superseded by a later frame
        canvas.hidden = false;
        // Where the axis is and how many pixels a character unit takes: what
        // the collision boxes hang from, and what a real-browser test reads.
        canvas.dataset.originX = String(drawn.originX);
        canvas.dataset.originY = String(drawn.originY);
        canvas.dataset.scale = String(drawn.scale);
        const size = `${canvas.width}x${canvas.height}`;
        if (needsFit || size !== lastPoseSize) {
          needsFit = false;
          lastPoseSize = size;
          viewportFit.fit();
        }
        previewStatusKind = "shown";
        status.textContent = "";
        status.className = "animation-player__preview-status";
        if (showClsn) {
          const boxes = poseClsn(frame, facing);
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

  /** The frames beside the current one, decoded and put behind it. */
  async function paintOnion(frameIndex: number, token: number): Promise<void> {
    const sides: { side: OnionLayer["side"]; index: number }[] = [
      { side: "previous", index: frameIndex - 1 },
      { side: "next", index: frameIndex + 1 },
    ];
    const wanted = sides.flatMap(({ side, index }) => {
      const neighbour = currentAnimation.frames[index];
      const placement = box.placements[index];
      if (
        neighbour === undefined ||
        placement === undefined ||
        placement === null ||
        isBlankFrame(neighbour)
      ) {
        return [];
      }
      return [{ side, frame: neighbour, placement }];
    });
    if (wanted.length === 0) return;
    const results = await resolvePixels(
      sffBytesNonNull,
      wanted.map(({ frame }) => [frame.group, frame.image] as const),
      activeOverride,
      options.bridgeOptions,
    );
    if (token !== selectionToken) return;
    const layers: OnionLayer[] = [];
    results.forEach((result, index) => {
      const item = wanted[index];
      if (item === undefined || !result.ok) return;
      layers.push({
        side: item.side,
        pixels: result.pixels,
        width: result.width,
        height: result.height,
        placement: item.placement,
      });
    });
    drawOnion(canvas, layers);
  }

  function showFrame(): void {
    updateFrameCounter();
    const frame = currentFrame();
    const token = ++selectionToken;

    if (frame.pose !== undefined) {
      showPoseFrame(frame, token);
      return;
    }
    delete canvas.dataset.model;

    if (isBlankFrame(frame)) {
      canvas.hidden = true;
      previewStatusKind = "blank";
      status.textContent = t(
        "animationPlayer.blankFrame",
        "Blank frame (no sprite for this frame).",
      );
      status.className =
        "animation-player__preview-status animation-player__preview-status--blank";
      return;
    }

    // The frame already on screen stays until the next one is drawn, so
    // playback does not blink; "Loading…" is only for a stage showing
    // nothing yet.
    if (canvas.hidden) {
      previewStatusKind = "loading";
      status.textContent = t("animationPlayer.loading", "Loading…");
      status.className = "animation-player__preview-status";
    }

    resolvePixels(
      sffBytesNonNull,
      [[frame.group, frame.image]],
      activeOverride,
      options.bridgeOptions,
    )
      .then(([result]) => {
        if (token !== selectionToken) return; // superseded by a later frame

        if (!result.ok) {
          showDecodeError(token, result.error);
          return;
        }

        const placement = box.placements[currentFrameIndex];
        drawPixels(
          canvas,
          result.pixels,
          result.width,
          result.height,
          placement === null ? undefined : { box, placement },
        );
        canvas.hidden = false;
        if (needsFit) {
          needsFit = false;
          viewportFit.fit();
        }
        previewStatusKind = "shown";
        status.textContent = "";
        status.className = "animation-player__preview-status";

        if (showClsn) {
          if (placement !== null) {
            // Collision boxes hang from the fixed origin, not from the
            // frame's sprite or offset (Ikemen GO char.go `DebugClsn.Add`).
            drawClsnOverlay(
              canvas,
              frame.clsn1,
              frame.clsn2,
              box.originX,
              box.originY,
            );
          }
        }
        if (showOnion) void paintOnion(currentFrameIndex, token);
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
    const ticks = effectiveTickDuration(currentFrame());
    timer = setTimeout(() => {
      const next = computeNextFrameIndex(
        currentFrameIndex,
        currentAnimation.frames.length,
        currentAnimation.loopStart,
        looping,
      );
      if (next === null) {
        playing = false;
        updatePlayPauseButton();
        return;
      }
      currentFrameIndex = next;
      showFrame();
      cues.frameShown(next);
      scheduleNextTick(true);
    }, tickClock.delay(ticks));
  }

  /** Ticks the animation has been through before the frame shown. */
  function elapsedTicks(): number {
    let ticks = 0;
    for (let index = 0; index < currentFrameIndex; index += 1) {
      ticks += effectiveTickDuration(currentAnimation.frames[index] ?? null);
    }
    return ticks;
  }

  function planCuesFor(animation: Animation): void {
    const stateDefs = (statesOfAnimation.get(animation.number) ?? [])
      .map((number) => allStates.find((s) => s.number === number))
      .filter((stateDef): stateDef is StateDef => stateDef !== undefined);
    const plan = planSoundCues(stateDefs);
    cues.setPlan(plan);
    soundsSwitch.setUndecided(plan.undecided);
  }

  function selectAnimation(animation: Animation): void {
    clearTimer();
    planCuesFor(animation);
    currentAnimation = animation;
    poseStage.setFrames(animation.frames);
    rebuildBox();
    currentFrameIndex = 0;
    playing = false;
    updatePlayPauseButton();
    showFrame();
  }

  function pausePlayback(): void {
    if (!playing) return;
    playing = false;
    clearTimer();
    cues.stop();
    updatePlayPauseButton();
  }

  playPauseButton.addEventListener("click", () => {
    if (playing) {
      pausePlayback();
      return;
    }
    playing = true;
    updatePlayPauseButton();
    cues.start(elapsedTicks());
    cues.frameShown(currentFrameIndex);
    scheduleNextTick();
  });

  stepButton.addEventListener("click", () => {
    if (playing) return;
    const next = computeNextFrameIndex(
      currentFrameIndex,
      currentAnimation.frames.length,
      currentAnimation.loopStart,
      looping,
    );
    if (next === null) return;
    currentFrameIndex = next;
    showFrame();
    cues.frameShown(next);
  });

  // A `<wuik-switch>` reports a user toggle through its own `wuik-change`
  // event, with the new state in `detail.checked`.
  loopSwitch.addEventListener("wuik-change", (event) => {
    looping = (event as CustomEvent<{ checked: boolean }>).detail.checked;
  });

  facingSwitch.addEventListener("wuik-change", (event) => {
    facing = (event as CustomEvent<{ checked: boolean }>).detail.checked
      ? -1
      : 1;
    showFrame();
  });

  onionSwitch.addEventListener("wuik-change", (event) => {
    showOnion = (event as CustomEvent<{ checked: boolean }>).detail.checked;
    showFrame();
  });

  collisionSwitch.addEventListener("wuik-change", (event) => {
    showClsn = (event as CustomEvent<{ checked: boolean }>).detail.checked;
    rebuildBox();
    showFrame();
  });

  updatePlayPauseButton();
  showFrame();

  // Live locale switching (backlog item 018): every static label, the
  // animation list's names and groups, the Play/Pause label and frame counter
  // (recomputed from their own already-tracked state), and the preview
  // status (only while it's showing this module's own translatable
  // "blank"/"loading" text) retranslate in place — playback position,
  // loop/collision-overlay state, and an in-flight decode are untouched.
  const stopFollowingNavigation = options.navigation?.onChange(() => {
    soundsSwitch.setAvailable(soundsAvailable());
    repaintRefs();
  });
  currentUnsubscribeLocaleChange = onLocaleChange(() => {
    setSectionHeader(
      header,
      t("animationPlayer.heading", "Animation"),
      t(
        "animationPlayer.description",
        "Play, step and loop any animation frame by frame, with its collision boxes.",
      ),
    );
    animationList.retranslate();
    repaintRefs();
    stepButton.textContent = t("animationPlayer.stepButton", "Step");
    stepButton.title = t(
      "animationPlayer.stepButtonTitle",
      "Step to the next frame (pause playback to enable)",
    );
    loopSwitch.setAttribute("label", t("animationPlayer.loopLabel", "Loop"));
    collisionSwitch.setAttribute(
      "label",
      t("animationPlayer.collisionLabel", "Show collision boxes"),
    );
    onionSwitch.setAttribute(
      "label",
      t("animationPlayer.onionLabel", "Onion skin"),
    );
    facingSwitch.setAttribute(
      "label",
      t("animationPlayer.facingLabel", "Facing left"),
    );
    clsnTooltip.setText(
      t(
        "animationPlayer.tooltipClsnText",
        "Attack (red) and vulnerability (blue) collision boxes for the current frame.",
      ),
      t("animationPlayer.tooltipClsnLabel", "What are collision boxes?"),
    );
    updatePlayPauseButton();
    updateFrameCounter();
    animationSource.textContent = t(
      "stateSource.buttonAnimation",
      "See the source of the animation",
    );
    if (previewStatusKind === "blank") {
      status.textContent = t(
        "animationPlayer.blankFrame",
        "Blank frame (no sprite for this frame).",
      );
    } else if (previewStatusKind === "loading") {
      status.textContent = t("animationPlayer.loading", "Loading…");
    } else if (previewStatusKind === "error" && missingSprite !== null) {
      status.textContent = missingSpriteText(
        missingSprite.group,
        missingSprite.image,
      );
    }
  });

  const stopFollowingLocale = currentUnsubscribeLocaleChange;
  currentUnsubscribeLocaleChange = () => {
    stopFollowingLocale?.();
    stopFollowingNavigation?.();
    cues.stop();
    soundsSwitch.destroy();
  };

  return {
    setPaletteOverride(overridePaletteBytes) {
      activeOverride = overridePaletteBytes;
      showFrame();
    },
    setPaletteSlot(slot) {
      paletteSlot = slot;
      showFrame();
    },
    pause: pausePlayback,
    hasAnimation: (number) => sortedAnimations.some((a) => a.number === number),
    showAnimation(number) {
      const animation = sortedAnimations.find((a) => a.number === number);
      if (animation === undefined) return false;
      animationList.reveal(number);
      selectAnimation(animation);
      return true;
    },
  };
}
