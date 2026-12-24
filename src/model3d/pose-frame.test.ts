import { describe, expect, it, vi } from "vitest";
import type { CharacterData, Frame } from "../wasm/types.ts";
import type { GlbInfo } from "./glb-info.ts";
import type { MeasureModelExtent, RenderModelFrame } from "./model-renderer.ts";
import { createPoseStage, viewScale } from "./pose-frame.ts";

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

function pose(tick: number, clsn1: Frame["clsn1"] = []): Frame {
  return {
    group: -1,
    image: -1,
    pose: { clip: "idle", tick },
    clsn1,
    clsn2: [],
  } as unknown as Frame;
}

function stageElement(width: number, height: number): HTMLElement {
  const element = document.createElement("div");
  Object.defineProperty(element, "clientWidth", { value: width });
  Object.defineProperty(element, "clientHeight", { value: height });
  return element;
}

function setup(extra: Partial<CharacterData> = {}) {
  const render = vi.fn<RenderModelFrame>().mockResolvedValue(undefined);
  const measure = vi
    .fn<MeasureModelExtent>()
    .mockResolvedValue({ left: -30, top: -170, right: 40, bottom: 0 });
  const stage = createPoseStage({
    character: character(extra),
    stage: stageElement(800, 400),
    render,
    measure,
  });
  const request = {
    facing: 1 as const,
    paletteSlot: 1,
    includeClsn: false,
    isCurrent: () => true,
  };
  return { render, measure, stage, request };
}

describe("createPoseStage", () => {
  it("measures the poses of the whole action once, each pose once, and frames every frame on that", async () => {
    const { stage, measure, render, request } = setup();
    const frames = [pose(0), pose(6), pose(0)];
    stage.setFrames(frames);
    const canvas = document.createElement("canvas");
    await stage.draw(canvas, frames[0], request);
    await stage.draw(canvas, frames[1], request);

    expect(measure).toHaveBeenCalledTimes(1);
    expect(measure.mock.calls[0]?.[1]).toEqual([
      { clip: "idle", tick: 0 },
      { clip: "idle", tick: 6 },
    ]);
    const views = render.mock.calls.map((call) => call[2].view);
    expect(views[0]).toEqual(views[1]);
    // The extent, the axis and a margin of 6 units all round: nothing cut, nothing jumping.
    expect(views[0]).toMatchObject({
      left: -36,
      top: -176,
      width: 82,
      height: 182,
    });
  });

  it("gives the axis to the collision boxes: where it is on the canvas, and the resolution", async () => {
    const { stage, request } = setup();
    stage.setFrames([pose(0)]);
    const drawn = await stage.draw(
      document.createElement("canvas"),
      pose(0),
      request,
    );
    // Stage 800 by 400 for a view of 82 by 182: 2.2 pixels a unit, so 3.
    expect(drawn.scale).toBe(3);
    expect(drawn.originX).toBe(36 * 3);
    expect(drawn.originY).toBe(176 * 3);
  });

  it("widens the view to the collision boxes only once they are shown, and measures again for the other facing", async () => {
    const { stage, measure, render, request } = setup();
    const frames = [pose(0, [{ left: 10, top: -60, right: 90, bottom: -40 }])];
    stage.setFrames(frames);
    const canvas = document.createElement("canvas");
    await stage.draw(canvas, frames[0], request);
    await stage.draw(canvas, frames[0], { ...request, includeClsn: true });
    const hidden = render.mock.calls[0]?.[2].view;
    const shown = render.mock.calls[1]?.[2].view;
    expect(hidden?.width).toBe(82);
    expect(shown?.width).toBe(132);

    await stage.draw(canvas, frames[0], { ...request, facing: -1 });
    expect(measure.mock.calls.at(-1)?.[2]).toBe(-1);
  });

  it("forgets the view when the animation changes", async () => {
    const { stage, measure, request } = setup();
    stage.setFrames([pose(0)]);
    const canvas = document.createElement("canvas");
    await stage.draw(canvas, pose(0), request);
    stage.setFrames([pose(9)]);
    await stage.draw(canvas, pose(9), request);
    expect(measure).toHaveBeenCalledTimes(2);
  });

  it("says the model is missing when the character has none, with the reason it was given", async () => {
    const { stage, render, request } = setup({
      model3d: undefined,
      model3dError: "The model hero.glb is not in the folder.",
    });
    stage.setFrames([pose(0)]);
    await expect(
      stage.draw(document.createElement("canvas"), pose(0), request),
    ).rejects.toThrow("The model hero.glb is not in the folder.");
    expect(render).not.toHaveBeenCalled();
  });

  it("passes on why the renderer failed", async () => {
    const { stage, render, request } = setup();
    render.mockRejectedValue(
      new Error("Clip idle does not exist in the model"),
    );
    stage.setFrames([pose(0)]);
    await expect(
      stage.draw(document.createElement("canvas"), pose(0), request),
    ).rejects.toThrow("Clip idle does not exist in the model");
  });
});

describe("viewScale", () => {
  const view = { left: 0, top: 0, width: 100, height: 200 };

  it("makes a unit at least as many pixels as the screen shows it with, a whole number", () => {
    expect(viewScale(view, { width: 800, height: 400 }, 1)).toBe(2);
    expect(viewScale(view, { width: 800, height: 400 }, 2)).toBe(4);
  });

  it("never goes under two pixels a unit (the model is supersampled, not multisampled), nor over what a drawing buffer can hold", () => {
    expect(viewScale(view, { width: 10, height: 10 }, 1)).toBe(2);
    expect(viewScale(view, { width: 100000, height: 100000 }, 1)).toBe(20);
  });
});
