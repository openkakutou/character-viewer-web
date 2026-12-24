// What the sections that play animations need to show a 3D frame
// (`character`'s docs/3d-character-extension.md, sections 2 and 5): the part of
// the fight plane an action covers, the model drawn in it crisp at the size
// the stage shows it, the axis cross and floor line as for sprites, and the
// collision boxes hung from the same axis.
import type { CharacterData, ClsnBox, Frame } from "../wasm/types.ts";
import {
  type Facing,
  type StageView,
  mirrorBoxForFacing,
} from "./model-pose.ts";
import {
  type MeasureModelExtent,
  type PoseRequest,
  type RenderModelFrame,
  measureModelExtent,
  renderModelFrame,
} from "./model-renderer.ts";

/** Room kept around everything the view holds, in character units, so the axis mark and box edges are not cut. */
const MARGIN = 6;
/**
 * Fewest canvas pixels per character unit. The context is made without
 * multisampling (in software WebGL it costs ten times the frame: 300 ms
 * against 27 ms for a 3D action), so the model is drawn at twice the size at
 * least and the screen scales it down: supersampled, not aliased.
 */
const MIN_SCALE = 2;
/** A drawing buffer wider or taller than this is refused by the GPU on small machines. */
const MAX_CANVAS_PIXELS = 4096;
/** Arm length of the axis cross, in character units (as for sprites, one canvas pixel). */
const AXIS_ARM = 3;

/** Where the axis is on the canvas drawn, and its resolution: what the collision boxes need. */
export interface PoseDrawn {
  originX: number;
  originY: number;
  /** Canvas pixels per character unit. */
  scale: number;
}

export interface PoseStageOptions {
  character: CharacterData;
  /** The element the canvas is shown in, whose size sets the resolution. */
  stage: HTMLElement;
  render?: RenderModelFrame;
  measure?: MeasureModelExtent;
}

export interface PoseDrawRequest {
  facing: Facing;
  paletteSlot: number;
  /** The collision boxes are shown: the view holds them too. */
  includeClsn: boolean;
  isCurrent: () => boolean;
}

export interface PoseStage {
  /** A new animation: its frames are what the view must cover from now on. */
  setFrames(frames: readonly Frame[]): void;
  /** Draws the pose of `frame`, in the view that covers every pose of the animation, so that nothing jumps from one frame to the next. */
  draw(
    canvas: HTMLCanvasElement,
    frame: Frame,
    request: PoseDrawRequest,
  ): Promise<PoseDrawn>;
}

function uniquePoses(frames: readonly Frame[]): PoseRequest[] {
  const seen = new Set<string>();
  const poses: PoseRequest[] = [];
  for (const frame of frames) {
    if (frame.pose === undefined) continue;
    const key = `${frame.pose.clip}\u0000${frame.pose.tick}`;
    if (seen.has(key)) continue;
    seen.add(key);
    poses.push({ clip: frame.pose.clip, tick: frame.pose.tick });
  }
  return poses;
}

function clsnBoxes(frames: readonly Frame[], facing: Facing): ClsnBox[] {
  const boxes: ClsnBox[] = [];
  for (const frame of frames) {
    if (frame.pose === undefined) continue;
    for (const box of [...frame.clsn1, ...frame.clsn2]) {
      boxes.push(mirrorBoxForFacing(box, facing));
    }
  }
  return boxes;
}

/** The pixels per character unit that make the view crisp in `stage`, at the screen's resolution. */
export function viewScale(
  view: Omit<StageView, "scale">,
  stage: { width: number; height: number },
  pixelRatio: number,
): number {
  const fit = Math.min(stage.width / view.width, stage.height / view.height);
  const wanted = Math.ceil(fit * pixelRatio);
  const largest = Math.max(view.width, view.height);
  const allowed = Math.max(1, Math.floor(MAX_CANVAS_PIXELS / largest));
  return Math.min(Math.max(MIN_SCALE, wanted), allowed);
}

function annotationColor(canvas: HTMLCanvasElement): string {
  const token = getComputedStyle(canvas)
    .getPropertyValue("--wuik-color-annotation-2")
    .trim();
  return token === "" ? "rgb(76, 201, 240)" : token;
}

/** The small cross at the axis and the faint floor line through it, as the sprite stages draw them. Real browser only. */
function drawAxisMark(canvas: HTMLCanvasElement, drawn: PoseDrawn): void {
  const ctx = canvas.getContext("2d");
  if (ctx === null) return;
  const { scale } = drawn;
  const x = drawn.originX;
  const y = drawn.originY;
  const arm = AXIS_ARM * scale;
  ctx.save();
  ctx.setLineDash([]);
  const strokes: [string, number][] = [
    ["rgba(0, 0, 0, 0.6)", 2 * scale],
    [annotationColor(canvas), scale],
  ];
  for (const [color, width] of strokes) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.globalAlpha = width === scale ? 0.9 : 0.5;
    ctx.beginPath();
    ctx.moveTo(x - arm, y);
    ctx.lineTo(x + arm, y);
    ctx.moveTo(x, y - arm);
    ctx.lineTo(x, y + arm);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.25;
  ctx.strokeStyle = annotationColor(canvas);
  ctx.lineWidth = scale;
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(canvas.width, y);
  ctx.stroke();
  ctx.restore();
}

export function createPoseStage(options: PoseStageOptions): PoseStage {
  const render = options.render ?? renderModelFrame;
  const measure = options.measure ?? measureModelExtent;
  let frames: readonly Frame[] = [];
  let cached: { key: string; view: Promise<Omit<StageView, "scale">> } | null =
    null;

  function viewFor(
    facing: Facing,
    includeClsn: boolean,
  ): Promise<Omit<StageView, "scale">> {
    const key = `${facing}|${includeClsn}`;
    if (cached !== null && cached.key === key) return cached.view;
    const model = options.character.model3d;
    const view = (async () => {
      if (model === undefined) {
        throw new Error(
          options.character.model3dError ?? "This character has no 3D model.",
        );
      }
      const extent = await measure(model, uniquePoses(frames), facing);
      let { left, top, right, bottom } = extent;
      // The axis is always in view, and so are the boxes when they are shown.
      left = Math.min(left, 0);
      right = Math.max(right, 0);
      top = Math.min(top, 0);
      bottom = Math.max(bottom, 0);
      if (includeClsn) {
        for (const box of clsnBoxes(frames, facing)) {
          left = Math.min(left, box.left, box.right);
          right = Math.max(right, box.left, box.right);
          top = Math.min(top, box.top, box.bottom);
          bottom = Math.max(bottom, box.top, box.bottom);
        }
      }
      left = Math.floor(left - MARGIN);
      top = Math.floor(top - MARGIN);
      right = Math.ceil(right + MARGIN);
      bottom = Math.ceil(bottom + MARGIN);
      return { left, top, width: right - left, height: bottom - top };
    })();
    cached = { key, view };
    // A failed measure must not stay cached: the next frame tries again.
    view.catch(() => {
      if (cached?.view === view) cached = null;
    });
    return view;
  }

  return {
    setFrames(next) {
      frames = next;
      cached = null;
    },
    async draw(canvas, frame, request) {
      const pose = frame.pose;
      if (pose === undefined) throw new Error("This frame has no 3D pose.");
      const model = options.character.model3d;
      if (model === undefined) {
        throw new Error(
          options.character.model3dError ?? "This character has no 3D model.",
        );
      }
      const base = await viewFor(request.facing, request.includeClsn);
      const stage = options.stage;
      const size = {
        width: stage.clientWidth > 0 ? stage.clientWidth : 600,
        height: stage.clientHeight > 0 ? stage.clientHeight : 400,
      };
      const scale = viewScale(base, size, window.devicePixelRatio || 1);
      const view: StageView = { ...base, scale };
      await render(
        canvas,
        model,
        {
          clip: pose.clip,
          tick: pose.tick,
          facing: request.facing,
          paletteSlot: request.paletteSlot,
          view,
        },
        request.isCurrent,
      );
      if (!request.isCurrent()) {
        return {
          originX: -view.left * scale,
          originY: -view.top * scale,
          scale,
        };
      }
      const drawn: PoseDrawn = {
        originX: -view.left * scale,
        originY: -view.top * scale,
        scale,
      };
      canvas.dataset.model = "3d";
      drawAxisMark(canvas, drawn);
      return drawn;
    },
  };
}

/** The collision boxes of a 3D frame as they are drawn over the model: mirrored about the axis for facing left, as the model turns. */
export function poseClsn(
  frame: Frame,
  facing: Facing,
): { clsn1: ClsnBox[]; clsn2: ClsnBox[] } {
  return {
    clsn1: frame.clsn1.map((box) => mirrorBoxForFacing(box, facing)),
    clsn2: frame.clsn2.map((box) => mirrorBoxForFacing(box, facing)),
  };
}
