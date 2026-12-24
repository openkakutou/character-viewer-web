import { describe, expect, it, vi } from "vitest";
import type { CharacterData, Frame } from "../wasm/types.ts";
import type { GlbInfo } from "./glb-info.ts";
import type { RenderModelFrame } from "./model-renderer.ts";
import { drawPose, poseClsnOverlay } from "./pose-frame.ts";

const info: GlbInfo = {
  clips: [{ name: "idle", duration: 1 }],
  variants: ["pal1", "pal2"],
  character: { scale: 96, groundOrigin: [0, 0, 0], rootBone: "root" },
};

function character(overrides: Partial<CharacterData> = {}): CharacterData {
  return {
    model3d: { bytes: new Uint8Array([1]), info },
    ...overrides,
  } as CharacterData;
}

const poseFrame = {
  group: -1,
  image: -1,
  pose: { clip: "idle", tick: 12 },
  clsn1: [{ left: 10, top: -60, right: 40, bottom: -40 }],
  clsn2: [],
} as unknown as Frame;

describe("drawPose", () => {
  it("draws the clip at the tick of the frame, for the facing and palette slot asked", async () => {
    const render = vi.fn<RenderModelFrame>().mockResolvedValue(undefined);
    const canvas = document.createElement("canvas");
    await drawPose(canvas, character(), poseFrame, -1, 2, () => true, render);
    expect(render).toHaveBeenCalledWith(
      canvas,
      expect.objectContaining({ info }),
      { clip: "idle", tick: 12, facing: -1, paletteSlot: 2 },
      expect.any(Function),
    );
  });

  it("says the model is missing when the character has none, with the reason it was given", async () => {
    const render = vi.fn<RenderModelFrame>();
    const lacking = character({
      model3d: undefined,
      model3dError: "The model hero.glb is not in the folder.",
    });
    await expect(
      drawPose(
        document.createElement("canvas"),
        lacking,
        poseFrame,
        1,
        1,
        () => true,
        render,
      ),
    ).rejects.toThrow("The model hero.glb is not in the folder.");
    expect(render).not.toHaveBeenCalled();
  });

  it("says a character that names no model has no 3D body to draw", async () => {
    const render = vi.fn<RenderModelFrame>();
    await expect(
      drawPose(
        document.createElement("canvas"),
        character({ model3d: undefined }),
        poseFrame,
        1,
        1,
        () => true,
        render,
      ),
    ).rejects.toThrow("This character has no 3D model.");
  });

  it("passes on why the renderer failed", async () => {
    const render = vi
      .fn<RenderModelFrame>()
      .mockRejectedValue(new Error("Clip idle does not exist in the model"));
    await expect(
      drawPose(
        document.createElement("canvas"),
        character(),
        poseFrame,
        1,
        1,
        () => true,
        render,
      ),
    ).rejects.toThrow("Clip idle does not exist in the model");
  });
});

describe("poseClsnOverlay", () => {
  it("hangs the boxes from the axis of the 3D canvas, as they are for facing right", () => {
    const overlay = poseClsnOverlay(poseFrame, 1);
    expect(overlay.axisX).toBe(240);
    expect(overlay.axisY).toBe(360);
    expect(overlay.clsn1).toEqual([
      { left: 10, top: -60, right: 40, bottom: -40 },
    ]);
  });

  it("mirrors them about the axis for facing left, the way the model turns", () => {
    const overlay = poseClsnOverlay(poseFrame, -1);
    expect(overlay.clsn1).toEqual([
      { left: -40, top: -60, right: -10, bottom: -40 },
    ]);
  });
});
