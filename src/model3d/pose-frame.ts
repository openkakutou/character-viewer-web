// What the sections that play animations need to show a 3D frame: draw the
// pose into their stage canvas and hang the collision boxes from the model's
// axis (`character`'s docs/3d-character-extension.md, sections 2 and 5).
import type { CharacterData, ClsnBox, Frame } from "../wasm/types.ts";
import {
  type Facing,
  PREVIEW_LAYOUT,
  mirrorBoxForFacing,
} from "./model-pose.ts";
import { type RenderModelFrame, renderModelFrame } from "./model-renderer.ts";

/**
 * Draws the pose of `frame` into `canvas` (sized to the 3D preview, one
 * character unit per pixel); rejects with an `Error` saying why it could not.
 */
export async function drawPose(
  canvas: HTMLCanvasElement,
  character: CharacterData,
  frame: Frame,
  facing: Facing,
  paletteSlot: number,
  isCurrent: () => boolean,
  render: RenderModelFrame = renderModelFrame,
): Promise<void> {
  const pose = frame.pose;
  if (pose === undefined) throw new Error("This frame has no 3D pose.");
  if (character.model3d === undefined) {
    throw new Error(
      character.model3dError ?? "This character has no 3D model.",
    );
  }
  await render(
    canvas,
    character.model3d,
    { clip: pose.clip, tick: pose.tick, facing, paletteSlot },
    isCurrent,
  );
}

export interface PoseClsnOverlay {
  clsn1: ClsnBox[];
  clsn2: ClsnBox[];
  axisX: number;
  axisY: number;
}

/** The collision boxes of a 3D frame as they are drawn over the model: from its axis, mirrored for facing left. */
export function poseClsnOverlay(frame: Frame, facing: Facing): PoseClsnOverlay {
  return {
    clsn1: frame.clsn1.map((box) => mirrorBoxForFacing(box, facing)),
    clsn2: frame.clsn2.map((box) => mirrorBoxForFacing(box, facing)),
    axisX: PREVIEW_LAYOUT.axisX,
    axisY: PREVIEW_LAYOUT.axisY,
  };
}
