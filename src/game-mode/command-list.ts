import { attachListNavigation } from "@openkakutou/web-ui-kit";
import type { CommandUse } from "../character-text/command-routes.ts";
import { onLocaleChange, t } from "../i18n/i18n.ts";
import type {
  MeasureModelExtent,
  RenderModelFrame,
} from "../model3d/model-renderer.ts";
import { createPoseStage, poseClsn } from "../model3d/pose-frame.ts";
import {
  LINK_SLOT,
  type SectionNavigation,
  createLink,
  sentenceWithLinks,
} from "../shell/navigation.ts";
// The Commands section (backlog item 025, grown from item 009's Special
// Moves list so that there is one place for both): the commands of the
// character's `.cmd` file as moves, each with its inputs drawn as Ikemen GO
// reads them, its time and buffer, and the states it leads to; a click plays
// the animation of the first of those states on the section's one stage.
// The list of every state, item 009's own, stays as the last group: a click
// force-plays that state's animation, a direct trigger like a MUGEN/Ikemen
// debug menu, not a simulation of real input.
// This is a near-twin of item 008's `animation-triggers.ts` rather than an
// addition to it, and reuses the same pure timing/decode/draw helpers that
// module already reuses from `animation-player.ts`/`sprite-browser.ts` —
// see .vibe/decisions/013-special-moves-own-section-not-merged-into-in-game-preview.md
// for why it is its own section with its own stage instead of a second
// list feeding item 008's own state machine, and
// .vibe/decisions/027-commands-section-grown-from-special-moves.md.
import { setSectionHeader } from "../shell/section-header.ts";
import {
  type SoundEffects,
  createCuePlayer,
  planSoundCues,
} from "../sounds/sound-cues.ts";
import { type SoundRef, soundReferences } from "../sounds/sound-references.ts";
import { createSoundsSwitch } from "../sounds/sounds-switch.ts";
import { STAGE_MARGIN, composeAnimationBox } from "../viewer/animation-box.ts";
import type { AnimationBox } from "../viewer/animation-box.ts";
import {
  MS_PER_TICK,
  computeNextFrameIndex,
  effectiveTickDuration,
  isBlankFrame,
} from "../viewer/animation-player.ts";
import { defaultDrawClsnOverlay } from "../viewer/animation-player.ts";
import { createTickClock } from "../viewer/animation-timing.ts";
import { renderInput } from "../viewer/command-input.ts";
import {
  type Move,
  type MoveKind,
  buildMoves,
  matchesMove,
} from "../viewer/command-moves.ts";
import {
  type StagePlacement,
  defaultDrawStagePixels,
} from "../viewer/stage-draw.ts";
import type { StateMark } from "../viewer/state-source.ts";
import { createViewportFit } from "../viewer/viewport-fit.ts";
import {
  type SpritePixelResult,
  type SpriteSheet,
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
import { moveDataText, moveTiming } from "./move-data.ts";
import { createStageControls } from "./stage-controls.ts";
import { createStateFacts } from "./state-facts.ts";

export interface CommandListOptions {
  /** Draws a 3D frame's pose into the stage canvas. Defaults to the real three.js renderer (loaded on first use); injectable for testing: jsdom has no WebGL. */
  renderModelFrame?: RenderModelFrame;
  /** Shows the source of the states named (the shell's popup); absent, there is no "See the source" button. */
  showStateSource?: (states: number[], mark?: StateMark) => void;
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
  /** Plays a sound of the character when the switch is on; absent, there is no switch. */
  soundEffects?: SoundEffects;
  /** How a name in this section opens what it names in another; absent, the names stay plain text. */
  navigation?: SectionNavigation;
  /** Decodes sprite pixels. Defaults to the real WASM bridge; injectable for testing. */
  resolveSpritePixels?: (
    sheet: SpriteSheet,
    requests: readonly (readonly [number, number])[],
    overridePaletteBytes: Uint8Array | null,
  ) => Promise<SpritePixelResult[]>;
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
 * Returned by `renderCommandList` so the workspace shell (item 020's
 * auto-pause-on-navigate-away convention) can stop playback from outside
 * without a full re-render, same shape as the other game-mode/viewer
 * playback handles.
 */
export interface CommandListHandle {
  /** Stops playback at the current frame, a no-op if nothing is playing. */
  pause(): void;
  /** The palette (an `.act` file's bytes, or `null` for each sprite's own) the frames decoded from now on are drawn with. */
  setPaletteOverride(overridePaletteBytes: Uint8Array | null): void;
  /** The palette slot (counting from 1) a 3D character's model is drawn in: its `palN` material variant. */
  setPaletteSlot(slot: number): void;
  /** Whether the character has this state. */
  hasState(number: number): boolean;
  /** Opens the list of states on one named in another section, chooses it and puts it in sight; false if there is none. */
  showState(number: number): boolean;
}

const noopHandle: CommandListHandle = {
  pause() {},
  setPaletteOverride() {},
  setPaletteSlot() {},
  hasState: () => false,
  showState: () => false,
};

/**
 * `renderCommandList` is only ever really invoked once per session, but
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

/** The states a row names one by one: the others are counted. */
const STATES_SHOWN = 3;
/** The sounds a line names one by one: the others are counted. */
const SOUNDS_SHOWN = 6;

function descriptionText(): string {
  return t(
    "commandList.description",
    "Each command of the character's command file, with its input, its time and buffer and the state and animation it leads to. Click one to see it play.",
  );
}

/** The signs of an input and what each asks of the player, as Ikemen GO reads them (src/input.go `ReadCommandSymbols`, ref 54d4148a). */
const LEGEND_SIGNS: ReadonlyArray<{
  sign: string;
  key: string;
  english: string;
}> = [
  { sign: ",", key: "then", english: "then, in this order" },
  { sign: "+", key: "together", english: "at the same time" },
  { sign: "|", key: "either", english: "either one" },
  {
    sign: "~",
    key: "release",
    english: "release the key (~30: hold it 30 ticks, then release)",
  },
  { sign: "/", key: "hold", english: "hold the key" },
  {
    sign: "$",
    key: "any",
    english: "any direction that contains it ($D is D, DF or DB)",
  },
  {
    sign: "*",
    key: "raw",
    english: "that direction on its own key, whatever else is held",
  },
  { sign: ">", key: "strict", english: "nothing pressed in between" },
  { sign: "N", key: "neutral", english: "no direction" },
];

function createLegend(): HTMLElement {
  const legend = document.createElement("details");
  legend.className = "command-list__legend";
  fillLegend(legend);
  return legend;
}

function fillLegend(legend: HTMLElement): void {
  const open = legend.hasAttribute("open");
  legend.replaceChildren();
  const summary = document.createElement("summary");
  summary.textContent = t("commandList.legend.title", "How to read an input");
  const facing = document.createElement("p");
  facing.className = "command-list__legend-facing";
  facing.textContent = t(
    "commandList.legend.facing",
    "Facing right: → is forward, ← is back, ↓ down, ↑ up, ↘ down-forward. Letters are buttons.",
  );
  const list = document.createElement("dl");
  list.className = "command-list__legend-signs";
  for (const entry of LEGEND_SIGNS) {
    const term = document.createElement("dt");
    term.textContent = entry.sign;
    const meaning = document.createElement("dd");
    meaning.textContent = t(`commandList.legend.${entry.key}`, entry.english);
    list.append(term, meaning);
  }
  legend.append(summary, facing, list);
  if (open) legend.setAttribute("open", "");
}

/** The base names of the files that define a negative state: the `.cmd` when its `[Statedef -1]` is there, and the state files. */
function filesChoosingStates(data: CharacterData): string[] {
  const base = (file: string): string =>
    file.replace(/\\/g, "/").split("/").pop() ?? file;
  const files = new Set<string>();
  if (data.commands.states.length > 0 && data.commandFile !== "") {
    files.add(base(data.commandFile));
  }
  for (const state of data.states ?? []) {
    if (state.number >= 0) continue;
    for (const part of state.parts) files.add(base(part.file));
  }
  return [...files];
}

/**
 * Renders the Commands section into `root`, replacing its previous
 * content (and any in-flight playback/decode state) entirely.
 * `character === null` or `sheet === null` (nothing loaded yet) renders
 * nothing, mirroring the sibling game-mode/viewer sections' own convention.
 */
export function renderCommandList(
  root: HTMLElement,
  character: CharacterData | null,
  sheet: SpriteSheet | null,
  options: CommandListOptions = {},
): CommandListHandle {
  currentUnsubscribeLocaleChange?.();
  currentUnsubscribeLocaleChange = undefined;
  currentDestroyViewportFit?.();
  currentDestroyViewportFit = undefined;
  root.replaceChildren();
  if (character === null || sheet === null) return noopHandle;
  // Narrowed into a fresh binding: TS does not carry a parameter's narrowed
  // type into a nested closure since it can't prove the parameter isn't
  // reassigned before the closure runs.
  const sheetNonNull: SpriteSheet = sheet;
  const data: CharacterData = character;

  let activeOverride: Uint8Array | null = null;
  let paletteSlot = 1;
  const resolvePixels =
    options.resolveSpritePixels ?? defaultResolveSpritePixels;
  const drawPixels = options.drawPixels ?? defaultDrawStagePixels;

  const panel = document.createElement("div");
  panel.className = "command-list";

  const header = document.createElement("wuik-section-header");
  header.className = "command-list__header";
  setSectionHeader(
    header,
    t("commandList.heading", "Commands"),
    descriptionText(),
  );
  panel.appendChild(header);

  const moves = buildMoves(data.commands, data.stateDefs);
  // The files that hold the character's negative states (-1, -2, -3: what runs
  // every tick and picks the state a command leads to), to name them when they
  // pick one in a script the viewer does not follow.
  const statesChosenIn = filesChoosingStates(data);
  const hasScripts = (data.states ?? []).some((state) =>
    state.parts.some((part) => /\.zss$/i.test(part.file)),
  );
  const sortedStateDefs = [...data.stateDefs].sort(
    (a, b) => a.number - b.number,
  );
  const stateByNumber = new Map<number, StateDef>();
  for (const stateDef of sortedStateDefs) {
    stateByNumber.set(stateDef.number, stateDef);
  }

  const facts = createStateFacts({
    character: data,
    navigation: options.navigation,
    showStateSource: options.showStateSource,
    commandsTo: (state) =>
      moves
        .filter((move) => move.kind === "move" && move.states.includes(state))
        .map((move) => move.name),
  });

  /** The line the source of a state opens on: its first attack's. */
  function attackMark(state: number | undefined): StateMark {
    const attacks = state === undefined ? null : facts.attacksOf(state);
    const type = attacks?.[0]?.type ?? "HitDef";
    return { kind: "attack", type, index: 0 };
  }

  const soundRefs = soundReferences(data.stateDefs);

  function soundText(ref: SoundRef): string {
    const key = `${ref.group}, ${ref.sample}`;
    if (ref.source === "own") return key;
    return t("commandList.soundCommon", "common {{key}}", { key });
  }

  /** The sounds the given states play, each once, the character's own first. */
  function soundsOfStates(numbers: readonly number[]): SoundRef[] {
    const found: SoundRef[] = [];
    for (const number of numbers) {
      for (const ref of soundRefs.byState.get(number) ?? []) {
        const known = found.some(
          (other) =>
            other.group === ref.group &&
            other.sample === ref.sample &&
            other.source === ref.source,
        );
        if (!known) found.push(ref);
      }
    }
    return found.sort(
      (a, b) => Number(a.source === "common") - Number(b.source === "common"),
    );
  }

  function soundsList(refs: readonly SoundRef[]): string {
    const shown = refs.slice(0, SOUNDS_SHOWN).map(soundText).join("; ");
    if (refs.length <= SOUNDS_SHOWN) return shown;
    return t("commandList.soundsMore", "{{sounds}} and {{count}} more", {
      sounds: shown,
      count: String(refs.length - SOUNDS_SHOWN),
    });
  }

  if (moves.length === 0 && sortedStateDefs.length === 0) {
    const empty = document.createElement("wuik-empty-state");
    empty.className = "command-list__empty";
    empty.setAttribute(
      "heading",
      t("commandList.emptyHeading", "Nothing to play"),
    );
    empty.textContent = t("commandList.empty", "No commands or states found.");
    panel.appendChild(empty);
    root.appendChild(panel);
    return noopHandle;
  }

  const body = document.createElement("div");
  body.className = "command-list__body";

  const browser = document.createElement("div");
  browser.className = "command-list__browser";

  const search = document.createElement("wuik-text-input");
  search.className = "command-list__search";
  search.setAttribute("type", "search");

  const count = document.createElement("p");
  count.className = "command-list__count";
  count.setAttribute("role", "status");

  const notice = document.createElement("wuik-empty-state");
  notice.className = "command-list__notice";

  const remap = document.createElement("p");
  remap.className = "command-list__remap";

  const legend = createLegend();
  legend.hidden = moves.length === 0;

  const groupsRoot = document.createElement("div");
  groupsRoot.className = "command-list__groups";
  groupsRoot.setAttribute("role", "group");

  const emptySearch = document.createElement("p");
  emptySearch.className = "command-list__empty-search";
  emptySearch.hidden = true;

  browser.append(search, count, notice, remap, legend, groupsRoot, emptySearch);

  const preview = document.createElement("wuik-panel");
  preview.className = "command-list__preview";

  const detail = document.createElement("div");
  detail.className = "command-list__detail";
  detail.hidden = true;

  const nowPlaying = document.createElement("p");
  nowPlaying.className = "command-list__now-playing";
  nowPlaying.textContent = t(
    "commandList.nowPlayingNone",
    "Select a command or a state to see it play.",
  );

  // The sounds of the state, or of the states of the move, being shown.
  const soundsLine = document.createElement("p");
  soundsLine.className = "command-list__sounds";
  soundsLine.hidden = true;

  // What to check a move frame by frame: the hit boxes, Step and the frame counted.
  const drawClsnOverlay = options.drawClsnOverlay ?? defaultDrawClsnOverlay;
  const controls = createStageControls();
  const stage = document.createElement("wuik-viewport");
  const poseStage = createPoseStage({
    character,
    stage,
    render: options.renderModelFrame,
    measure: options.measureModelExtent,
  });
  stage.className = "command-list__stage";
  const canvas = document.createElement("canvas");
  canvas.className = "command-list__canvas";
  canvas.hidden = true;
  stage.appendChild(canvas);
  const viewportFit = createViewportFit(stage);
  currentDestroyViewportFit = viewportFit.destroy;

  const status = document.createElement("p");
  status.className = "command-list__status";

  // The sounds a state plays with its animation, at their frame or tick.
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

  // What plays and the switch for its sounds share a line.
  const sourceNow = document.createElement("wuik-button");
  sourceNow.className = "command-list__source command-list__source--now";
  sourceNow.setAttribute("variant", "ghost");
  sourceNow.hidden = true;
  sourceNow.textContent = t("stateSource.button", "See the source");
  sourceNow.addEventListener("click", () => {
    const state = Number(sourceNow.dataset.state);
    if (!Number.isNaN(state) && sourceNow.dataset.state !== "") {
      options.showStateSource?.([state], attackMark(state));
    }
  });
  const playingRow = document.createElement("div");
  playingRow.className = "command-list__playing-row";
  playingRow.append(nowPlaying, sourceNow, soundsSwitch.element);

  preview.append(
    detail,
    playingRow,
    soundsLine,
    controls.element,
    stage,
    status,
  );
  body.append(browser, preview);
  panel.appendChild(body);
  root.appendChild(panel);

  let currentAnimation: Animation | null = null;
  const spriteByKey = new Map<string, Sprite>();
  for (const group of data.sprites) {
    for (const sprite of group.sprites) {
      spriteByKey.set(`${sprite.group},${sprite.image}`, sprite);
    }
  }
  let box: AnimationBox | null = null;
  let needsFit = true;
  let currentFrameIndex = 0;
  let currentStateNumber: number | null = null;
  let playing = false;
  let showClsn = false;
  const tickClock = createTickClock();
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
    status.className = "command-list__status command-list__status--error";
  }

  /** A 3D frame: the model drawn in the pose. */
  function showPoseFrame(frame: Frame, token: number): void {
    if (canvas.hidden) {
      previewStatusKind = "loading";
      status.textContent = t("commandList.loading", "Loading…");
      status.className = "command-list__status";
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
        status.className = "command-list__status";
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
        "commandList.blankFrame",
        "Blank frame (no sprite for this frame).",
      );
      status.className = "command-list__status command-list__status--blank";
      return;
    }

    // The frame already on screen stays until the next one is drawn, so
    // playback does not blink; "Loading…" is only for a stage showing
    // nothing yet.
    if (canvas.hidden) {
      previewStatusKind = "loading";
      status.textContent = t("commandList.loading", "Loading…");
      status.className = "command-list__status";
    }

    resolvePixels(sheetNonNull, [[frame.group, frame.image]], activeOverride)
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
        status.className = "command-list__status";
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
      cues.frameShown(next);
      scheduleNextTick(true);
    }, tickClock.delay(ticks));
  }

  /** `nowPlaying`'s current content, as data rather than a pre-formatted
   * string — retranslated in place on a locale change by re-running
   * `updateNowPlaying` from whichever state is currently active. */
  type NowPlayingState =
    | { kind: "none" }
    | { kind: "playing"; state: number; animation: number }
    | { kind: "stopped"; state: number }
    | { kind: "selected-no-animation"; state: number }
    | { kind: "selected-no-state" };
  let nowPlayingState: NowPlayingState = { kind: "none" };

  function updateNowPlaying(): void {
    paintNowPlaying();
    const state =
      "state" in nowPlayingState ? nowPlayingState.state : undefined;
    sourceNow.hidden =
      state === undefined || options.showStateSource === undefined;
    sourceNow.dataset.state = state === undefined ? "" : String(state);
  }

  function paintNowPlaying(): void {
    switch (nowPlayingState.kind) {
      case "none":
        nowPlaying.textContent = t(
          "commandList.nowPlayingNone",
          "Select a command or a state to see it play.",
        );
        return;
      case "playing":
        nowPlaying.replaceChildren(
          sentenceWithLinks(
            t(
              "commandList.nowPlayingPlaying",
              "Now playing: State {{state}} — Animation {{anim}}",
              { state: String(nowPlayingState.state), anim: LINK_SLOT },
            ),
            [
              createLink(
                options.navigation,
                { section: "animation", number: nowPlayingState.animation },
                String(nowPlayingState.animation),
                "commands:animation",
              ),
            ],
            "",
          ),
        );
        return;
      case "stopped":
        nowPlaying.textContent = t(
          "commandList.nowPlayingStopped",
          "State {{state}} (stopped)",
          { state: String(nowPlayingState.state) },
        );
        return;
      case "selected-no-animation":
        nowPlaying.textContent = t(
          "commandList.nowPlayingSelectedNoAnim",
          "State {{state}} selected — no animation",
          { state: String(nowPlayingState.state) },
        );
        return;
      case "selected-no-state":
        // The detail and the status already say it.
        nowPlaying.textContent = "";
    }
  }

  /** The number of the animation a state names (by `anim`, or by its own number when unset) when the .air has none of that number; else null. */
  function animationTheAirLacks(state: number | null): number | null {
    const stateDef = data.stateDefs.find((entry) => entry.number === state);
    if (stateDef === undefined || stateDef.headerExprs.anim !== undefined) {
      return null;
    }
    const number = stateDef.anim === 0 ? stateDef.number : stateDef.anim;
    if (number < 0) return null;
    if (data.animations.some((animation) => animation.number === number)) {
      return null;
    }
    return number;
  }

  /** Shows the distinct "nothing to play" status, skipping the decode pipeline entirely. */
  function showUnavailable(): void {
    canvas.hidden = true;
    if (nowPlayingState.kind === "selected-no-state") {
      status.textContent = t(
        "commandList.unavailableNoState",
        "The data names no state this command leads to.",
      );
    } else {
      const missing = animationTheAirLacks(currentStateNumber);
      if (missing === null) {
        status.textContent = t(
          "commandList.unavailable",
          "No animation associated with this state.",
        );
      } else {
        status.textContent = t(
          "commandList.unavailableMissing",
          "State {{state}} plays animation {{animation}}, which the .air does not define.",
          {
            state: String(currentStateNumber),
            animation: String(missing),
          },
        );
      }
    }
    status.className = "command-list__status command-list__status--unavailable";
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

  /** Stops playback, freezing the current frame, and clears the active button's pressed state. */
  function stopPlayback(): void {
    clearTimer();
    cues.stop();
    playing = false;
    controls.setSteppable(currentAnimation !== null);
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
    cues.setPlan({ cues: [], undecided: 0 });
    soundsSwitch.setUndecided(0);
    if (activeButton) {
      activeButton.removeAttribute("selected");
    }
    activeButton = null;
    currentStateNumber = null;
    canvas.hidden = true;
    previewStatusKind = "shown";
    status.textContent = "";
    status.className = "command-list__status";
    nowPlayingState = { kind: "none" };
    updateNowPlaying();
    hideDetail();
  }

  /**
   * `state` is a number, not a `StateDef`: a move can lead to a state the
   * files read do not define. `replay` plays it again even when its row is
   * already the active one (a state chosen in a move's detail).
   */
  function triggerState(
    state: number,
    resolvedAnimation: Animation | null,
    button: HTMLElement,
    replay = false,
  ): void {
    cues.setPlan({ cues: [], undecided: 0 });
    soundsSwitch.setUndecided(0);
    // Re-clicking the currently selected row stops it in place instead of
    // restarting it — the only "stop" affordance this section has, same as
    // item 008's own animation triggers.
    if (activeButton === button && !replay) {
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
    currentStateNumber = state;
    button.setAttribute("selected", "");

    if (resolvedAnimation === null) {
      playing = false;
      currentAnimation = null;
      nowPlayingState = {
        kind: "selected-no-animation",
        state,
      };
      updateNowPlaying();
      showUnavailable();
      return;
    }

    currentAnimation = resolvedAnimation;
    poseStage.setFrames(resolvedAnimation.frames);
    // One box for the whole animation: one scale, a fixed origin; fitted
    // once per animation, never per frame (item 031).
    box = composeAnimationBox(resolvedAnimation.frames, spriteByKey, {
      includeClsn: showClsn,
      includeOrigin: true,
      margin: STAGE_MARGIN,
    });
    needsFit = true;
    currentFrameIndex = 0;
    playing = true;
    controls.setSteppable(false);
    nowPlayingState = {
      kind: "playing",
      state,
      animation: resolvedAnimation.number,
    };
    updateNowPlaying();
    const plan = planSoundCues(
      stateByNumber.has(state) ? [stateByNumber.get(state) as StateDef] : [],
    );
    cues.setPlan(plan);
    soundsSwitch.setUndecided(plan.undecided);
    cues.start(0);
    showFrame();
    cues.frameShown(0);
    scheduleNextTick();
  }

  // ---- The groups of rows: the moves, the engine's commands, the computer's,
  // and every state (item 009's own list).

  type GroupId = MoveKind | "states";

  interface RowEntry {
    /** What is hidden when the search leaves this row out. */
    shown: HTMLElement;
    /** The row a click, a focus or a selection is about. */
    row: HTMLElement;
    matched: boolean;
    move: Move | null;
    stateNumber: number | null;
  }

  interface GroupView {
    id: GroupId;
    wrapper: HTMLElement;
    toggle: HTMLElement;
    labelSpan: HTMLElement;
    countSpan: HTMLElement;
    items: HTMLElement;
    entries: RowEntry[];
  }

  const groupViews: GroupView[] = [];
  const GROUP_ORDER: readonly GroupId[] = [
    "move",
    "internal",
    "computer",
    "states",
  ];

  function groupLabel(id: GroupId): string {
    switch (id) {
      case "move":
        return t("commandList.group.move", "Moves");
      case "internal":
        return t("commandList.group.internal", "Common to every character");
      case "computer":
        return t("commandList.group.computer", "Computer's own");
      case "states":
        return t("commandList.group.states", "All states");
    }
  }

  function createGroup(id: GroupId, container: "div" | "ul"): GroupView {
    const wrapper = document.createElement("div");
    wrapper.className = "command-list__group";
    const toggle = document.createElement("wuik-list-row");
    toggle.className = "command-list__group-toggle";
    toggle.setAttribute("expandable", "");
    toggle.setAttribute("heading-level", "3");
    const labelSpan = document.createElement("span");
    const countSpan = document.createElement("span");
    countSpan.className = "command-list__group-count";
    toggle.append(labelSpan, " ", countSpan);
    const items = document.createElement(container);
    items.className =
      id === "states" ? "command-list__list" : "command-list__group-items";
    wrapper.append(toggle, items);
    groupsRoot.appendChild(wrapper);
    const view: GroupView = {
      id,
      wrapper,
      toggle,
      labelSpan,
      countSpan,
      items,
      entries: [],
    };
    toggle.addEventListener("click", () => toggleGroup(view));
    groupViews.push(view);
    return view;
  }

  function groupView(id: GroupId): GroupView {
    const existing = groupViews.find((view) => view.id === id);
    if (existing !== undefined) return existing;
    return createGroup(id, id === "states" ? "ul" : "div");
  }

  // Moves

  const moveViews: Array<{ move: Move; row: HTMLElement; extra: HTMLElement }> =
    [];
  let detailShown:
    | {
        kind: "move";
        move: Move;
        row: HTMLElement;
        played: number | undefined;
      }
    | { kind: "state"; state: number }
    | null = null;

  function statesText(states: readonly number[]): string {
    if (states.length === 0) return "";
    const shown = states.slice(0, STATES_SHOWN).join(", ");
    if (states.length === 1) {
      return t("commandList.leadsOne", "State {{states}}", { states: shown });
    }
    if (states.length <= STATES_SHOWN) {
      return t("commandList.leadsMany", "States {{states}}", {
        states: shown,
      });
    }
    return t("commandList.leadsMore", "States {{states}} and {{count}} more", {
      states: shown,
      count: String(states.length - STATES_SHOWN),
    });
  }

  function extraText(move: Move): string {
    const parts: string[] = [];
    if (move.inputs.length > 1) {
      parts.push(
        t("commandList.inputsCount", "{{count}} inputs", {
          count: String(move.inputs.length),
        }),
      );
    }
    const leads = statesText(move.states);
    if (leads !== "") parts.push(leads);
    return parts.join(" · ");
  }

  /** The kit's second text of a row, only when there is one: it makes the row taller. */
  function paintExtra(extra: HTMLElement, move: Move): void {
    const text = extraText(move);
    extra.textContent = text;
    extra.slot = text === "" ? "" : "secondary";
  }

  for (const move of moves) {
    const row = document.createElement("wuik-list-row");
    row.className = "command-list__move";
    row.dataset.name = move.name;
    row.dataset.group = move.kind;
    const nameSpan = document.createElement("span");
    nameSpan.className = "command-list__move-name";
    nameSpan.textContent = move.name;
    const first = move.inputs[0];
    const drawn = document.createElement("span");
    drawn.className = "command-list__move-input";
    if (first !== undefined) {
      drawn.appendChild(renderInput(first.parsed, first.raw));
    }
    const extra = document.createElement("span");
    extra.className = "command-list__move-extra";
    paintExtra(extra, move);
    row.append(nameSpan, drawn, extra);
    row.addEventListener("click", () => selectMove(move, row));
    const view = groupView(move.kind);
    view.items.appendChild(row);
    view.entries.push({
      shown: row,
      row,
      matched: true,
      move,
      stateNumber: null,
    });
    moveViews.push({ move, row, extra });
  }

  function playableState(number: number): {
    animation: Animation | null;
  } {
    const stateDef = stateByNumber.get(number);
    if (stateDef === undefined) return { animation: null };
    return {
      animation: resolveStateAnimation(stateDef, data.animations),
    };
  }

  function stateChipText(number: number): string {
    const stateDef = stateByNumber.get(number);
    if (stateDef === undefined) {
      return t(
        "commandList.leadsNotRead",
        "State {{number}} (not in the files read)",
        { number: String(number) },
      );
    }
    if (playableState(number).animation === null) {
      return t(
        "commandList.leadsNoAnimation",
        "State {{number}} (no animation)",
        { number: String(number) },
      );
    }
    return t("commandList.leadsState", "State {{number}}", {
      number: String(number),
    });
  }

  function ticksText(ticks: number): string {
    if (ticks === 1) return t("commandList.tickOne", "1 tick");
    return t("commandList.tickMany", "{{count}} ticks", {
      count: String(ticks),
    });
  }

  /** The states whose sounds the sounds line shows; none hides it. */
  let soundsSubject: readonly number[] = [];

  function showSounds(states: readonly number[]): void {
    soundsSubject = states;
    const refs = soundsOfStates(states);
    soundsLine.hidden = refs.length === 0;
    soundsLine.replaceChildren();
    if (refs.length === 0) return;
    const shown = refs
      .slice(0, SOUNDS_SHOWN)
      .map((ref) =>
        ref.source === "own"
          ? createLink(
              options.navigation,
              { section: "sounds", group: ref.group, sample: ref.sample },
              soundText(ref),
              `commands:sound:${ref.group},${ref.sample}`,
            )
          : document.createTextNode(soundText(ref)),
      );
    const more = refs.length - SOUNDS_SHOWN;
    const list = sentenceWithLinks(
      t("commandList.sounds", "Sounds: {{sounds}}", { sounds: LINK_SLOT }),
      shown,
      "; ",
    );
    soundsLine.append(list);
    if (more > 0) {
      soundsLine.append(
        t("commandList.soundsRest", " and {{count}} more", {
          count: String(more),
        }),
      );
    }
  }

  /** What is said of the state being played, painted again when another of the move's states plays. */
  const factsRoot = document.createElement("div");
  factsRoot.className = "command-list__facts";

  /** A state's timing, computed from the boxes of the animation it plays, and its attack, read from its text. */
  function stateLine(number: number, named: boolean): HTMLElement[] {
    const animation = playableState(number).animation;
    const text = moveDataText(
      animation === null ? null : moveTiming(animation),
      facts.attacksOf(number),
    );
    if (text === null) return [];
    const line = document.createElement("p");
    line.className = "command-list__move-data";
    line.textContent = named
      ? t("commandList.moveDataState", "State {{number}}: {{text}}", {
          number: String(number),
          text,
        })
      : text;
    return [line];
  }

  /** How a command reaches a state that a variable carries it to. */
  function throughLine(move: Move, state: number): HTMLElement[] {
    const route = move.use?.routes.find(
      (candidate) => candidate.state === state && candidate.from === null,
    );
    if (route === undefined || route.through === null) return [];
    const line = document.createElement("p");
    line.className = "command-list__path";
    line.textContent = t(
      "commandList.through",
      "By way of {{variable}}, which state {{state}} sets when the command is done",
      {
        variable: route.through.variable,
        state: String(route.through.setIn),
      },
    );
    return [line];
  }

  function paintMoveFacts(move: Move, played: number): void {
    factsRoot.replaceChildren(
      ...stateLine(played, move.states.length > 1),
      ...throughLine(move, played),
      ...facts.render(played),
    );
  }

  function detailName(text: string): HTMLElement {
    const name = document.createElement("h3");
    name.className = "command-list__detail-name";
    name.textContent = text;
    return name;
  }

  function hideDetail(): void {
    detailShown = null;
    detail.replaceChildren();
    detail.hidden = true;
    showSounds([]);
  }

  function showStateDetail(number: number): void {
    detailShown = { kind: "state", state: number };
    detail.hidden = false;
    showSounds([number]);
    const name = t("commandList.triggerButton", "State {{number}}", {
      number: String(number),
    });
    detail.replaceChildren(detailName(name), factsRoot);
    factsRoot.replaceChildren(
      ...stateLine(number, false),
      ...facts.render(number),
    );
  }

  function showMoveDetail(
    move: Move,
    row: HTMLElement,
    played: number | undefined,
  ): void {
    detailShown = { kind: "move", move, row, played };
    detail.hidden = false;
    showSounds(move.states);
    if (played === undefined) factsRoot.replaceChildren();
    else paintMoveFacts(move, played);

    const variants = document.createElement("ul");
    variants.className = "command-list__variants";
    for (const input of move.inputs) {
      const item = document.createElement("li");
      item.className = "command-list__variant";
      const written = document.createElement("code");
      written.className = "command-list__written";
      written.textContent = input.raw;
      const timing = document.createElement("span");
      timing.className = "command-list__timing";
      timing.textContent = t(
        "commandList.timing",
        "Time {{time}}, buffer {{buffer}}",
        {
          time: ticksText(input.time),
          buffer: ticksText(input.bufferTime),
        },
      );
      item.append(renderInput(input.parsed, input.raw), written, timing);
      variants.appendChild(item);
    }

    const leads = document.createElement("div");
    leads.className = "command-list__leads";
    if (move.states.length === 0) leads.append(...leadsNowhere(move));
    else leads.append(...leadsToStates(move, row));
    detail.replaceChildren(detailName(move.name), variants, leads, factsRoot);
  }

  /** What is shown, again: the language or what can be opened changed. */
  function paintDetail(): void {
    if (detailShown === null) return;
    if (detailShown.kind === "state") {
      showStateDetail(detailShown.state);
      return;
    }
    const { move, row, played } = detailShown;
    showMoveDetail(move, row, played);
  }

  function leadsLabel(...content: (Node | string)[]): HTMLElement {
    const label = document.createElement("span");
    label.className = "command-list__leads-label";
    label.append(...content);
    return label;
  }

  function leadsToStates(move: Move, row: HTMLElement): HTMLElement[] {
    const parts = [leadsLabel(t("commandList.leadsTo", "Leads to"))];
    for (const number of move.states) {
      const chip = document.createElement("wuik-button");
      chip.className = "command-list__leads-state";
      chip.setAttribute("variant", "secondary");
      chip.textContent = stateChipText(number);
      chip.addEventListener("click", () => {
        playLinked(number, row);
        paintMoveFacts(move, number);
        detailShown = { kind: "move", move, row, played: number };
      });
      parts.push(chip);
    }
    const show = options.showStateSource;
    if (show !== undefined) {
      const states = [...move.states];
      const source = document.createElement("wuik-button");
      source.className = "command-list__source";
      source.setAttribute("variant", "ghost");
      source.textContent = t("stateSource.button", "See the source");
      source.addEventListener("click", () =>
        show(states, attackMark(states[0])),
      );
      parts.push(source);
    }
    return [...parts, ...untoldStates(move.use)];
  }

  function linkedStates(
    sentence: string,
    states: readonly number[],
  ): HTMLElement {
    const links = [...new Set(states)].map((state) =>
      createLink(
        options.navigation,
        { section: "commands", state },
        t("commandList.leadsState", "State {{number}}", {
          number: String(state),
        }),
        `commands:leads:${state}`,
      ),
    );
    return leadsLabel(sentenceWithLinks(sentence, links, ", "));
  }

  /** The states a command leads to that only a match can tell. */
  function untoldStates(use: CommandUse | null): HTMLElement[] {
    if (use === null || use.untold.length === 0) return [];
    return [
      leadsLabel(
        t(
          "commandList.leadsUntold",
          "Leads to a state its text computes: {{expressions}}",
          { expressions: use.untold.join("; ") },
        ),
      ),
    ];
  }

  /** What is told of a command that no state of every tick takes to a state. */
  function leadsNowhere(move: Move): HTMLElement[] {
    const { use } = move;
    if (use === null) {
      if (statesChosenIn.length === 0) {
        return [
          leadsLabel(
            t("commandList.leadsNone", "Leads to no state in the data."),
          ),
        ];
      }
      // A script is read for its controllers only, not for its functions.
      if (hasScripts) {
        return [
          leadsLabel(
            t(
              "commandList.leadsChosenIn",
              "Its state is chosen in {{files}}, which the viewer does not follow.",
              { files: statesChosenIn.join(", ") },
            ),
          ),
        ];
      }
      return [
        leadsLabel(
          t(
            "commandList.leadsUnread",
            "No state of the files read asks for this command.",
          ),
        ),
      ];
    }

    const parts: HTMLElement[] = [];
    for (const route of use.routes) {
      if (route.from === null) continue;
      const sentence = t(
        "commandList.leadsFrom",
        "In state {{from}}, goes on to {{states}}",
        { from: String(route.from), states: LINK_SLOT },
      );
      parts.push(linkedStates(sentence, [route.state]));
    }
    parts.push(...untoldStates(use));
    if (use.readIn.length > 0) {
      const sentence = t(
        "commandList.leadsReadIn",
        "Read in {{states}}, which the viewer cannot follow to a state.",
        { states: LINK_SLOT },
      );
      parts.push(linkedStates(sentence, use.readIn));
    }
    return parts;
  }

  function playLinked(number: number, row: HTMLElement): void {
    triggerState(number, playableState(number).animation, row, true);
  }

  function selectMove(move: Move, row: HTMLElement): void {
    // A second click on the move being shown stops it, as for a state.
    if (activeButton === row) {
      if (playing) {
        stopPlayback();
      } else {
        clearSelection();
      }
      return;
    }
    const firstWithAnimation = move.states.find(
      (number) => playableState(number).animation !== null,
    );
    const target = firstWithAnimation ?? move.states[0];
    showMoveDetail(move, row, target);
    if (target === undefined) {
      triggerNoState(row);
      return;
    }
    playLinked(target, row);
  }

  /** Selects a row whose command leads to no state: there is nothing to play, and the status says so. */
  function triggerNoState(button: HTMLElement): void {
    clearTimer();
    cues.setPlan({ cues: [], undecided: 0 });
    soundsSwitch.setUndecided(0);
    if (activeButton) activeButton.removeAttribute("selected");
    activeButton = button;
    currentStateNumber = null;
    button.setAttribute("selected", "");
    playing = false;
    currentAnimation = null;
    nowPlayingState = { kind: "selected-no-state" };
    updateNowPlaying();
    showUnavailable();
  }

  // States (item 009's list)

  const rowSounds: Array<{ element: HTMLElement; number: number }> = [];
  const triggerButtons: Array<{
    button: HTMLElement;
    label: HTMLElement;
    hint: HTMLElement | null;
    number: number;
  }> = [];

  // "All states" is a long list that most people never open: its rows are
  // made the first time it is open, searched, or asked for by a link.
  const statesGroup = sortedStateDefs.length > 0 ? groupView("states") : null;
  let statesBuilt = false;
  function ensureStatesBuilt(): void {
    if (statesBuilt || statesGroup === null) return;
    statesBuilt = true;
    for (const stateDefEntry of sortedStateDefs) {
      const resolvedAnimation = resolveStateAnimation(
        stateDefEntry,
        data.animations,
      );

      const item = document.createElement("li");
      item.className = "command-list__item";
      const button = document.createElement("wuik-list-row");
      button.className = "command-list__trigger";

      const label = document.createElement("span");
      label.className = "command-list__label";
      label.textContent = t("commandList.triggerButton", "State {{number}}", {
        number: String(stateDefEntry.number),
      });
      button.appendChild(label);

      // The kit's second text of a row: what the state plays, when it plays.
      const stateSounds = soundsOfStates([stateDefEntry.number]);
      if (stateSounds.length > 0) {
        const soundsText = document.createElement("span");
        soundsText.slot = "secondary";
        soundsText.className = "command-list__row-sounds";
        soundsText.textContent = t(
          "commandList.soundsRow",
          "Sounds {{sounds}}",
          {
            sounds: soundsList(stateSounds),
          },
        );
        button.appendChild(soundsText);
        rowSounds.push({ element: soundsText, number: stateDefEntry.number });
      }

      let hint: HTMLElement | null = null;
      if (resolvedAnimation === null) {
        hint = document.createElement("span");
        hint.className = "command-list__hint";
        hint.slot = "end";
        hint.textContent = t("commandList.hintNoAnimation", "no animation");
        button.appendChild(hint);
      }
      triggerButtons.push({
        button,
        label,
        hint,
        number: stateDefEntry.number,
      });

      button.addEventListener("click", () => {
        if (activeButton !== button) showStateDetail(stateDefEntry.number);
        triggerState(stateDefEntry.number, resolvedAnimation, button);
      });
      item.appendChild(button);
      statesGroup.items.appendChild(item);
      statesGroup.entries.push({
        shown: item,
        row: button,
        matched: true,
        move: null,
        stateNumber: stateDefEntry.number,
      });
    }
  }

  groupViews.sort(
    (a, b) => GROUP_ORDER.indexOf(a.id) - GROUP_ORDER.indexOf(b.id),
  );
  for (const view of groupViews) groupsRoot.appendChild(view.wrapper);

  // ---- Search, open and closed groups

  let query = "";
  const openWhenBrowsing = new Set<GroupId>(["move"]);
  if (moves.every((move) => move.kind !== "move")) {
    openWhenBrowsing.clear();
    openWhenBrowsing.add("states");
  }
  /** Groups the user opened or closed during this search. */
  const manual = new Map<GroupId, boolean>();

  function isSearching(): boolean {
    return query.trim() !== "";
  }

  function matchedIn(view: GroupView): number {
    return view.entries.filter((entry) => entry.matched).length;
  }

  function isOpen(view: GroupView): boolean {
    if (!isSearching()) return openWhenBrowsing.has(view.id);
    const chosen = manual.get(view.id);
    if (chosen !== undefined) return chosen;
    return matchedIn(view) > 0;
  }

  function toggleGroup(view: GroupView): void {
    const nowOpen = !isOpen(view);
    if (isSearching()) {
      manual.set(view.id, nowOpen);
    } else if (nowOpen) {
      openWhenBrowsing.add(view.id);
    } else {
      openWhenBrowsing.delete(view.id);
    }
    paintGroups();
  }

  /** How many rows a group has, built or not. */
  function groupSize(view: GroupView): number {
    if (view.id === "states") return sortedStateDefs.length;
    return view.entries.length;
  }

  function paintGroups(): void {
    const searching = isSearching();
    for (const view of groupViews) {
      if (view.id === "states" && isOpen(view)) ensureStatesBuilt();
    }
    for (const view of groupViews) {
      const matches = matchedIn(view);
      const open = isOpen(view);
      view.wrapper.hidden = searching && matches === 0;
      view.items.hidden = !open;
      view.toggle.toggleAttribute("expanded", open);
      view.labelSpan.textContent = groupLabel(view.id);
      view.countSpan.textContent = `(${searching ? matches : groupSize(view)})`;
      if (open) {
        for (const entry of view.entries) {
          const hidden = !entry.matched;
          if (entry.shown.hidden !== hidden) entry.shown.hidden = hidden;
        }
      }
    }
  }

  function stateMatches(number: number, typed: readonly string[]): boolean {
    return typed.every(
      (word) => "state".startsWith(word) || String(number).startsWith(word),
    );
  }

  function filter(): void {
    // A search looks at every state, built or not.
    if (isSearching()) ensureStatesBuilt();
    const typed = query
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word !== "");
    for (const view of groupViews) {
      for (const entry of view.entries) {
        if (entry.move !== null) {
          entry.matched = matchesMove(entry.move, query);
        } else if (entry.stateNumber !== null) {
          entry.matched = stateMatches(entry.stateNumber, typed);
        }
      }
    }
    paintGroups();
    paintCount();
  }

  function paintCount(): void {
    const total = moves.length;
    const shown = moveViews.filter(({ move }) =>
      groupViews.some((view) =>
        view.entries.some((entry) => entry.move === move && entry.matched),
      ),
    ).length;
    if (isSearching()) {
      count.textContent = t(
        "commandList.countFiltered",
        "Commands: {{shown}} of {{total}}",
        { shown: String(shown), total: String(total) },
      );
    } else {
      count.textContent = t("commandList.count", "Commands: {{total}}", {
        total: String(total),
      });
    }
    const anyMatch = groupViews.some((view) => matchedIn(view) > 0);
    emptySearch.hidden = !(isSearching() && !anyMatch);
    emptySearch.textContent = t(
      "commandList.emptySearch",
      "No command or state matches \u201C{{query}}\u201D.",
      { query: query.trim() },
    );
  }

  search.addEventListener("wuik-input", (event) => {
    query = (event as CustomEvent<{ value: string }>).detail.value;
    manual.clear();
    filter();
  });

  search.addEventListener("keydown", (event) => {
    const key = (event as KeyboardEvent).key;
    const first = firstShownEntry();
    if (first === null) return;
    if (key === "Enter") {
      event.preventDefault();
      first.row.click();
    } else if (key === "ArrowDown") {
      event.preventDefault();
      first.row.focus();
    }
  });

  function firstShownEntry(): RowEntry | null {
    for (const view of groupViews) {
      if (view.wrapper.hidden || view.items.hidden) continue;
      const entry = view.entries.find((candidate) => candidate.matched);
      if (entry !== undefined) return entry;
    }
    return null;
  }

  function paintNotices(): void {
    notice.hidden = true;
    if (moves.length > 0) return;
    notice.hidden = false;
    notice.setAttribute(
      "heading",
      t("commandList.noticeHeading", "No commands to show"),
    );
    if (data.commandError !== undefined && data.commandError !== "") {
      notice.textContent = t(
        "commandList.fileError",
        "The command file {{file}} could not be read: {{error}}",
        { file: data.commandFile, error: data.commandError },
      );
    } else if (data.commandFile === "") {
      notice.textContent = t(
        "commandList.noFile",
        "This character has no command file.",
      );
    } else {
      notice.textContent = t(
        "commandList.fileEmpty",
        "No command found in {{file}}: the file is not in the folder, or has none.",
        { file: data.commandFile },
      );
    }
  }

  function paintRemap(): void {
    const changed = Object.entries(data.commands.remap).filter(
      ([from, to]) => from !== to,
    );
    remap.hidden = changed.length === 0;
    if (changed.length === 0) return;
    const pairs = changed
      .map(([from, to]) =>
        t("commandList.remapPair", "{{from}} is read as {{to}}", { from, to }),
      )
      .join(", ");
    remap.textContent = t(
      "commandList.remap",
      "The file remaps buttons: {{pairs}}.",
      { pairs },
    );
  }

  attachListNavigation(groupsRoot, { preferredRow: () => activeButton });
  search.setAttribute("label", t("commandList.searchLabel", "Find a command"));
  search.setAttribute(
    "placeholder",
    t("commandList.searchPlaceholder", "Name, input (QCF, 236) or state"),
  );
  groupsRoot.setAttribute(
    "aria-label",
    t("commandList.listLabel", "Commands and states"),
  );
  paintNotices();
  paintRemap();
  filter();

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
    setSectionHeader(
      header,
      t("commandList.heading", "Commands"),
      descriptionText(),
    );
    search.setAttribute(
      "label",
      t("commandList.searchLabel", "Find a command"),
    );
    search.setAttribute(
      "placeholder",
      t("commandList.searchPlaceholder", "Name, input (QCF, 236) or state"),
    );
    groupsRoot.setAttribute(
      "aria-label",
      t("commandList.listLabel", "Commands and states"),
    );
    fillLegend(legend);
    paintNotices();
    paintRemap();
    for (const view of moveViews) {
      paintExtra(view.extra, view.move);
    }
    paintDetail();
    showSounds(soundsSubject);
    for (const entry of rowSounds) {
      entry.element.textContent = t(
        "commandList.soundsRow",
        "Sounds {{sounds}}",
        {
          sounds: soundsList(soundsOfStates([entry.number])),
        },
      );
    }
    filter();
    for (const entry of triggerButtons) {
      entry.label.textContent = t(
        "commandList.triggerButton",
        "State {{number}}",
        { number: String(entry.number) },
      );
      if (entry.hint) {
        entry.hint.textContent = t(
          "commandList.hintNoAnimation",
          "no animation",
        );
      }
    }
    updateNowPlaying();
    if (
      nowPlayingState.kind === "selected-no-animation" ||
      nowPlayingState.kind === "selected-no-state"
    ) {
      showUnavailable();
    } else if (previewStatusKind === "blank") {
      status.textContent = t(
        "commandList.blankFrame",
        "Blank frame (no sprite for this frame).",
      );
    } else if (previewStatusKind === "loading") {
      status.textContent = t("commandList.loading", "Loading…");
    }
  });

  const stopFollowingNavigation = options.navigation?.onChange(() => {
    soundsSwitch.setAvailable(soundsAvailable());
    paintDetail();
    showSounds(soundsSubject);
    updateNowPlaying();
  });
  const previousTeardown = currentUnsubscribeLocaleChange;
  currentUnsubscribeLocaleChange = () => {
    previousTeardown?.();
    stopFollowingNavigation?.();
    cues.stop();
    soundsSwitch.destroy();
  };

  return {
    setPaletteOverride(overridePaletteBytes) {
      activeOverride = overridePaletteBytes;
    },
    setPaletteSlot(slot) {
      paletteSlot = slot;
    },
    hasState: (number) => stateByNumber.has(number),
    showState(number) {
      ensureStatesBuilt();
      const entry = triggerButtons.find(
        (candidate) => candidate.number === number,
      );
      if (entry === undefined) return false;
      if (isSearching()) {
        query = "";
        search.setAttribute("value", "");
        manual.clear();
        filter();
      }
      openWhenBrowsing.add("states");
      paintGroups();
      if (activeButton !== entry.button) entry.button.click();
      entry.button.scrollIntoView?.({ block: "nearest" });
      entry.button.focus();
      return true;
    },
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
