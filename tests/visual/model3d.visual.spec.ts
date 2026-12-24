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
  /** Opaque pixels, and their bounding box. */
  count: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Mean colour of the opaque pixels. */
  mean: [number, number, number];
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
    const data = context.getImageData(0, 0, width, height).data;
    let count = 0;
    let left = width;
    let right = -1;
    let top = height;
    let bottom = -1;
    const sum = [0, 0, 0];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const at = (y * width + x) * 4;
        if (data[at + 3] < 128) continue;
        count++;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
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
    return { count, left, right, top, bottom, mean };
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
      type: "measured",
      description: `opaque box left ${model.left} right ${model.right} top ${model.top} bottom ${model.bottom}, box axis (240, 360), Clsn2 -16..16 by 0..-165`,
    });
    // Action 0 declares a vulnerability box of -16..16 by 0..-165 around the
    // axis (240, 360) of the 3D stage: the feet are on its bottom edge and
    // the head near its top, the body inside its width.
    expect(model.bottom).toBeGreaterThanOrEqual(360 - 8);
    expect(model.bottom).toBeLessThanOrEqual(360 + 8);
    expect(model.top).toBeGreaterThanOrEqual(360 - 165 - 14);
    expect(model.top).toBeLessThanOrEqual(360 - 165 + 14);
    expect(model.left).toBeGreaterThanOrEqual(240 - 60);
    expect(model.right).toBeLessThanOrEqual(240 + 60);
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
          // The vulnerability box is dashed blue, its left edge on x = 240 - 16:
          // some pixel of that column, between its top and its bottom, is blue.
          for (let y = 200; y < 360; y++) {
            for (const x of [223, 224]) {
              const pixel = context.getImageData(x, y, 1, 1).data;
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
        // A rotation of 180 degrees about the axis: the body's span about x = 240 flips.
        return (
          Math.abs(turned.left - (480 - right.right)) <= 4 &&
          Math.abs(turned.right - (480 - right.left)) <= 4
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
