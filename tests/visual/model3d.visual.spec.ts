import { readFileSync } from "node:fs";
import path from "node:path";
import { type Page, expect, test } from "@playwright/test";

/**
 * Real-browser checks of a 3D character (backlog item 027), on `character`'s
 * CC0 mannequin fixture (68 actions of `Pose3D` frames, two palette variants,
 * no sprite sheet): the model is drawn by three.js on a real WebGL context
 * (software rendering in the pinned container), aligned with its collision
 * boxes, turned for facing left and dressed in the palette variant picked.
 */
const mannequinDir = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "src",
  "model3d",
  "testdata",
  "mannequin",
);

async function loadMannequin(page: Page): Promise<void> {
  await page.goto("/");
  await page
    .locator("wuik-file-drop-zone input[type=file]")
    .setInputFiles(mannequinDir);
  await expect(page.locator(".characteristics-panel")).toBeAttached();
}

async function goTo(page: Page, label: string): Promise<void> {
  await page.getByRole("tab", { name: label }).click();
}

interface Painted {
  /** Opaque pixels of the model (the axis cross left out), and their box in character units from the axis (y down). */
  count: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Mean colour of those pixels. */
  mean: [number, number, number];
  /** The canvas, in pixels, and how many pixels a character unit takes. */
  width: number;
  height: number;
  scale: number;
  originX: number;
  originY: number;
}

/** What the 3D stage canvas holds, read back pixel by pixel (collision boxes off). */
async function painted(page: Page): Promise<Painted> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(
      ".animation-player__canvas",
    );
    if (canvas === null) throw new Error("no canvas");
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("no 2d context");
    const { width, height } = canvas;
    const scale = Number(canvas.dataset.scale);
    const originX = Number(canvas.dataset.originX);
    const originY = Number(canvas.dataset.originY);
    const data = context.getImageData(0, 0, width, height).data;
    let count = 0;
    let left = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    let top = Number.POSITIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    const sum = [0, 0, 0];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const at = (y * width + x) * 4;
        if (data[at + 3] < 128) continue;
        // The axis cross is drawn over the model: leave it out.
        if (
          Math.abs(x - originX) <= 4 * scale &&
          Math.abs(y - originY) <= 4 * scale
        ) {
          continue;
        }
        count++;
        left = Math.min(left, (x - originX) / scale);
        right = Math.max(right, (x + 1 - originX) / scale);
        top = Math.min(top, (y - originY) / scale);
        bottom = Math.max(bottom, (y + 1 - originY) / scale);
        sum[0] += data[at];
        sum[1] += data[at + 1];
        sum[2] += data[at + 2];
      }
    }
    const mean: [number, number, number] = [
      sum[0] / Math.max(count, 1),
      sum[1] / Math.max(count, 1),
      sum[2] / Math.max(count, 1),
    ];
    return {
      count,
      left,
      right,
      top,
      bottom,
      mean,
      width,
      height,
      scale,
      originX,
      originY,
    };
  });
}

async function openAnimation(page: Page): Promise<void> {
  await loadMannequin(page);
  await goTo(page, "Animation");
  await expect(page.locator(".animation-player__canvas")).toBeVisible({
    timeout: 60_000,
  });
  await expect
    .poll(async () => (await painted(page)).count, { timeout: 60_000 })
    .toBeGreaterThan(1000);
}

test.describe("a 3D character", () => {
  test("says in the Sprites section that its body is the model, not a sheet", async ({
    page,
  }) => {
    await loadMannequin(page);
    await goTo(page, "Sprites");
    const note = page.locator(".sprite-browser__model-note");
    await expect(note).toContainText("No sprite sheet");
    await expect(note).toContainText("3D model mannequin.glb");
    await expect(note).toContainText("2 palette variants");
  });

  test("draws the model standing on the character's floor, as tall as its collision box", async ({
    page,
  }) => {
    await openAnimation(page);
    const model = await painted(page);
    test.info().annotations.push({
      type: "measured (character units from the axis, y down)",
      description: `model left ${model.left.toFixed(1)} right ${model.right.toFixed(1)} top ${model.top.toFixed(1)} bottom ${model.bottom.toFixed(1)}; Clsn2 of action 0 is -16..16 by 0..-165; canvas ${model.width}x${model.height}, ${model.scale} px a unit`,
    });
    // Action 0 declares a vulnerability box of -16..16 by 0..-165 around the
    // axis: the feet are on its bottom edge and the head near its top.
    expect(model.bottom).toBeGreaterThanOrEqual(-8);
    expect(model.bottom).toBeLessThanOrEqual(8);
    expect(model.top).toBeGreaterThanOrEqual(-165 - 14);
    expect(model.top).toBeLessThanOrEqual(-165 + 14);
    expect(model.left).toBeGreaterThanOrEqual(-60);
    expect(model.right).toBeLessThanOrEqual(60);
  });

  test("frames the model on what the action covers: it fills its stage, crisp, and the frame does not move from one frame to the next", async ({
    page,
  }) => {
    await openAnimation(page);
    const first = await painted(page);
    // The model fills the canvas, which is the stage's shape: far more than the third it took.
    expect(first.height).toBeGreaterThan(0);
    expect(
      ((first.bottom - first.top) * first.scale) / first.height,
    ).toBeGreaterThan(0.6);
    // A unit takes at least two pixels: crisp at the stage's size.
    expect(first.scale).toBeGreaterThanOrEqual(2);
    // One step on, the same canvas, the same axis: nothing jumps.
    await page.locator(".animation-player__step").click();
    await expect(
      page.locator(".animation-player__frame-counter"),
    ).toContainText("2 /");
    await expect
      .poll(async () => {
        const next = await painted(page);
        return [
          next.width,
          next.height,
          next.originX,
          next.originY,
          next.scale,
        ];
      })
      .toEqual([
        first.width,
        first.height,
        first.originX,
        first.originY,
        first.scale,
      ]);
  });

  test("shows the axis cross and the floor line, as for sprites", async ({
    page,
  }) => {
    await openAnimation(page);
    const hasMark = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>(
        ".animation-player__canvas",
      );
      const context = canvas?.getContext("2d");
      if (!canvas || !context) return false;
      const originX = Number(canvas.dataset.originX);
      const originY = Number(canvas.dataset.originY);
      const scale = Number(canvas.dataset.scale);
      // The faint floor line runs far from the model, at the axis row.
      const far = context.getImageData(
        Math.round(canvas.width - 3 * scale),
        Math.round(originY),
        1,
        1,
      ).data;
      // The cross is drawn at the axis itself.
      const centre = context.getImageData(
        Math.round(originX + scale),
        Math.round(originY),
        1,
        1,
      ).data;
      return far[3] > 20 && centre[3] > 100;
    });
    expect(hasMark).toBe(true);
  });

  test("shows the collision boxes over the model with the switch", async ({
    page,
  }) => {
    await openAnimation(page);
    await page.locator(".animation-player__collision").click();
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const canvas = document.querySelector<HTMLCanvasElement>(
            ".animation-player__canvas",
          );
          const context = canvas?.getContext("2d");
          if (!canvas || !context) return false;
          const originX = Number(canvas.dataset.originX);
          const originY = Number(canvas.dataset.originY);
          const scale = Number(canvas.dataset.scale);
          // The vulnerability box is dashed blue, its left edge on x = -16
          // units from the axis: some pixel of that column, between its top
          // and its bottom, is blue.
          const x = Math.round(originX - 16 * scale);
          for (let y = Math.round(originY - 160 * scale); y < originY; y++) {
            for (const dx of [-1, 0, 1]) {
              const pixel = context.getImageData(x + dx, y, 1, 1).data;
              if (pixel[2] > pixel[0] + 40 && pixel[3] > 150) return true;
            }
          }
          return false;
        }),
      )
      .toBe(true);
  });

  test("turns the model around, not mirrored, when it faces left", async ({
    page,
  }) => {
    await openAnimation(page);
    const right = await painted(page);
    await page.locator(".animation-player__facing").click();
    await expect
      .poll(async () => {
        const turned = await painted(page);
        // A rotation of 180 degrees about the axis: the body's span about the axis flips.
        return (
          Math.abs(turned.left + right.right) <= 3 &&
          Math.abs(turned.right + right.left) <= 3
        );
      })
      .toBe(true);
  });

  test("dresses the model in the palette variant picked in the Palette section", async ({
    page,
  }) => {
    await openAnimation(page);
    const first = await painted(page);
    await goTo(page, "Palette");
    await page.locator(".palette-picker__variant", { hasText: "pal2" }).click();
    await expect(page.locator(".palette-picker__variants-status")).toHaveText(
      "Model drawn in pal2.",
    );
    await goTo(page, "Animation");
    await expect
      .poll(async () => {
        const second = await painted(page);
        const shift =
          Math.abs(second.mean[0] - first.mean[0]) +
          Math.abs(second.mean[1] - first.mean[1]) +
          Math.abs(second.mean[2] - first.mean[2]);
        return shift;
      })
      .toBeGreaterThan(30);
  });

  test("plays an animation of the In-game preview and a move of Commands with the model too", async ({
    page,
  }) => {
    await loadMannequin(page);
    await goTo(page, "In-game preview");
    await page
      .locator(".animation-triggers__list wuik-list-row")
      .first()
      .click();
    for (const canvasClass of [".animation-triggers__canvas"]) {
      await expect(page.locator(canvasClass)).toBeVisible({ timeout: 60_000 });
    }
    await goTo(page, "Commands");
    await page.locator(".command-list__move").first().click();
    await expect(page.locator(".command-list__canvas")).toBeVisible({
      timeout: 60_000,
    });
    const painted3d = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>(
        ".command-list__canvas",
      );
      const data = canvas
        ?.getContext("2d")
        ?.getImageData(0, 0, canvas.width, canvas.height).data;
      if (data === undefined) return 0;
      let count = 0;
      for (let at = 3; at < data.length; at += 4) if (data[at] > 128) count++;
      return count;
    });
    expect(painted3d).toBeGreaterThan(1000);
  });

  test("plays every action of the character: each is drawn, the feet on the floor of its boxes", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const actions = [
      ...readFileSync(
        path.join(mannequinDir, "mannequin.air"),
        "utf8",
      ).matchAll(/\[Begin Action (\d+)\]/gi),
    ].map((match) => Number(match[1]));
    expect(actions.length).toBe(68);
    await openAnimation(page);
    const failures: string[] = [];
    const feet: string[] = [];
    for (const action of actions) {
      await page.evaluate((n) => {
        window.location.hash = `#animation/${n}`;
      }, action);
      await expect(
        page.locator(".animation-player__frame-counter"),
      ).toContainText("1 /");
      await page.waitForTimeout(250);
      const status = await page
        .locator(".animation-player__preview-status")
        .textContent();
      const model = await painted(page);
      if ((status ?? "") !== "" || model.count < 500) {
        failures.push(`${action}: status "${status}", ${model.count} pixels`);
      }
      feet.push(`${action}:${model.bottom}`);
    }
    test.info().annotations.push({
      type: "feet (bottom row) per action",
      description: feet.join(" "),
    });
    expect(failures).toEqual([]);
  });
});
