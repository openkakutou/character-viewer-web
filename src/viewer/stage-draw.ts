// Drawing of one animation frame onto a stage canvas that is the size of the
// whole animation's box (see animation-box.ts): the sprite is put at its
// placement, mirrored if the frame is flipped, and a discreet axis mark is
// drawn at the fixed origin. The mark is a stage aid only: the GIF export
// composites its own pixels and never draws it. Real-browser only (jsdom has
// no 2D canvas), so tests inject a stub instead, like `drawPixels` elsewhere
// and `docs/testing.md` explains.
import type { AnimationBox, FramePlacement } from "./animation-box.ts";
import { defaultDrawPixels } from "./sprite-browser.ts";

/** A frame's place in its animation's box, as handed to a stage's `drawPixels`. */
export interface StagePlacement {
  box: AnimationBox;
  placement: FramePlacement;
}

/** Arm length of the axis cross, in canvas pixels (the viewport zooms it with the sprite). */
const AXIS_ARM = 3;

function annotationColor(canvas: HTMLCanvasElement): string {
  const token = getComputedStyle(canvas)
    .getPropertyValue("--wuik-color-annotation-2")
    .trim();
  return token === "" ? "rgb(76, 201, 240)" : token;
}

/** A small cross at the origin and a faint ground line through it, with a dark halo so it reads on any sprite. */
function drawAxisMark(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  box: AnimationBox,
): void {
  const x = box.originX + 0.5;
  const y = box.originY + 0.5;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  const strokes: [string, number][] = [
    ["rgba(0, 0, 0, 0.6)", 2],
    [annotationColor(canvas), 1],
  ];
  for (const [color, width] of strokes) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.globalAlpha = width === 1 ? 0.9 : 0.5;
    ctx.beginPath();
    ctx.moveTo(x - AXIS_ARM, y);
    ctx.lineTo(x + AXIS_ARM + 1, y);
    ctx.moveTo(x, y - AXIS_ARM);
    ctx.lineTo(x, y + AXIS_ARM + 1);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.25;
  ctx.strokeStyle = annotationColor(canvas);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(box.width, y);
  ctx.stroke();
  ctx.restore();
}

/**
 * The stages' default `drawPixels`. Without a placement it is the plain
 * sprite draw; with one, the canvas takes the box's size, so every frame of
 * the animation shares one pixel grid and one origin.
 */
export function defaultDrawStagePixels(
  canvas: HTMLCanvasElement,
  pixels: Uint8Array,
  width: number,
  height: number,
  placed?: StagePlacement,
): void {
  if (placed === undefined) {
    defaultDrawPixels(canvas, pixels, width, height);
    return;
  }
  const { box, placement } = placed;
  canvas.width = box.width;
  canvas.height = box.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const sprite = document.createElement("canvas");
  sprite.width = width;
  sprite.height = height;
  sprite
    .getContext("2d")
    ?.putImageData(
      new ImageData(new Uint8ClampedArray(pixels), width, height),
      0,
      0,
    );

  ctx.imageSmoothingEnabled = false;
  ctx.save();
  ctx.translate(
    placement.flipH ? placement.x + placement.width : placement.x,
    placement.flipV ? placement.y + placement.height : placement.y,
  );
  ctx.scale(placement.flipH ? -1 : 1, placement.flipV ? -1 : 1);
  ctx.drawImage(sprite, 0, 0);
  ctx.restore();

  drawAxisMark(ctx, canvas, box);
}

/** A frame beside the one shown, as the onion skin draws it. */
export interface OnionLayer {
  side: "previous" | "next";
  pixels: Uint8Array;
  width: number;
  height: number;
  placement: FramePlacement;
}

const ONION_TINT: Record<OnionLayer["side"], string> = {
  previous: "rgba(255, 80, 80, 0.55)",
  next: "rgba(80, 140, 255, 0.55)",
};

/**
 * Draws the frames beside the one shown behind it, as faint silhouettes (red
 * for the previous, blue for the next), on the animation's own box: where the
 * character comes from and where it goes. Real-browser only, like the rest of
 * this file.
 */
export function defaultDrawOnion(
  canvas: HTMLCanvasElement,
  layers: readonly OnionLayer[],
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  for (const layer of layers) {
    const sprite = document.createElement("canvas");
    sprite.width = layer.width;
    sprite.height = layer.height;
    const spriteContext = sprite.getContext("2d");
    if (!spriteContext) continue;
    spriteContext.putImageData(
      new ImageData(
        new Uint8ClampedArray(layer.pixels),
        layer.width,
        layer.height,
      ),
      0,
      0,
    );
    spriteContext.globalCompositeOperation = "source-atop";
    spriteContext.fillStyle = ONION_TINT[layer.side];
    spriteContext.fillRect(0, 0, layer.width, layer.height);

    const { placement } = layer;
    ctx.save();
    ctx.globalCompositeOperation = "destination-over";
    ctx.globalAlpha = 0.7;
    ctx.imageSmoothingEnabled = false;
    ctx.translate(
      placement.flipH ? placement.x + placement.width : placement.x,
      placement.flipV ? placement.y + placement.height : placement.y,
    );
    ctx.scale(placement.flipH ? -1 : 1, placement.flipV ? -1 : 1);
    ctx.drawImage(sprite, 0, 0);
    ctx.restore();
  }
}
