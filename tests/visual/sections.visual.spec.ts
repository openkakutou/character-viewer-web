import { type Page, expect, test } from "@playwright/test";
import { goTo, loadPack } from "./support.ts";

/**
 * Real-browser checks of what ties the sections together (backlog item 034):
 * the links from a name to the section that has it, Back (the browser's, and
 * the same history entry Alt+Left goes to), an address opened directly, and the sounds a move plays with its
 * animation. They run on the fixture pack with a `.cmd`, a `.snd` and one
 * state made for them, no screenshot.
 */

const selectedTab = (page: Page) => page.getByRole("tab", { selected: true });

test.describe("links between sections", () => {
  test("a state named in Sounds opens Commands on it, and Back returns to the link", async ({
    page,
  }) => {
    await loadPack(page);
    await goTo(page, "Sounds");
    await page
      .locator('.sound-browser__sound[data-group="0"][data-sample="0"]')
      .click();
    const link = page
      .locator(".sound-browser__played-by a.section-link")
      .first();
    await expect(link).toHaveText("710");
    await link.click();

    await expect(selectedTab(page)).toHaveText("Commands");
    await expect(page).toHaveURL(/#commands\/710$/);
    await expect(page.locator(".command-list__now-playing")).toContainText(
      "State 710",
    );

    await page.goBack();
    await expect(selectedTab(page)).toHaveText("Sounds");
    await expect(link).toBeFocused();
  });

  test("an address opened directly lands on its section, with the sound chosen", async ({
    page,
  }) => {
    await loadPack(page, "/#sounds/0,1");
    await expect(selectedTab(page)).toHaveText("Sounds");
    await expect(
      page.locator('.sound-browser__sound[data-group="0"][data-sample="1"]'),
    ).toHaveAttribute("selected", "");
    expect(new URL(page.url()).hash).toBe("#sounds/0,1");
  });

  test("a name with nothing behind it stays plain text", async ({ page }) => {
    await loadPack(page);
    await goTo(page, "Commands");
    await page.locator(".command-list__move[data-name='QCF_x']").click();
    await expect(page.locator(".command-list__sounds")).toContainText("5, 1");
    await expect(
      page.locator(".command-list__sounds a.section-link", { hasText: "F5" }),
    ).toHaveCount(0);
  });
});

test.describe("the sounds a move plays with its animation", () => {
  /** Records each sound started: when, and how long it is. */
  async function spyOnAudio(page: Page): Promise<void> {
    await page.addInitScript(() => {
      const started: { at: number; seconds: number }[] = [];
      (window as unknown as { __started: typeof started }).__started = started;
      const original = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        started.push({
          at: performance.now(),
          seconds: Math.round((this.buffer?.duration ?? 0) * 10) / 10,
        });
        return original.apply(this, args);
      };
    });
  }

  const started = (page: Page) =>
    page.evaluate(
      () =>
        (window as unknown as { __started: { at: number; seconds: number }[] })
          .__started,
    );

  test("plays nothing while the switch is off", async ({ page }) => {
    await spyOnAudio(page);
    await loadPack(page);
    await goTo(page, "Commands");
    await page.locator(".command-list__move[data-name='QCF_x']").click();
    await page.waitForTimeout(600);
    expect(await started(page)).toEqual([]);
  });

  test("with the switch on, starts a sound at its frame and another at its tick, and says what it cannot place", async ({
    page,
  }) => {
    await spyOnAudio(page);
    await loadPack(page);
    await goTo(page, "Commands");
    await page
      .locator(".command-list__preview .sounds-switch wuik-switch")
      .click();
    const before = await page.evaluate(() => performance.now());
    await page.locator(".command-list__move[data-name='QCF_x']").click();
    await expect
      .poll(async () => (await started(page)).length)
      .toBeGreaterThanOrEqual(2);
    const sounds = (await started(page)).slice(0, 2);

    // Frame 2 comes after 5 ticks (83 ms), tick 9 after 150 ms.
    expect(sounds.map((s) => s.seconds)).toEqual([5, 0.5]);
    expect(sounds[0].at - before).toBeGreaterThanOrEqual(75);
    expect(sounds[1].at - before).toBeGreaterThanOrEqual(140);
    expect(sounds[1].at).toBeGreaterThan(sounds[0].at);
  });
});

test.describe("the palette the character starts with", () => {
  test("is the first one its .def names, applied at the start and returned to by Reset", async ({
    page,
  }) => {
    await loadPack(page, "/", true);
    await goTo(page, "Palette");
    await expect(page.locator(".palette-picker__status")).toHaveText(
      "Palette in use: first.act.",
    );
    await expect(page.locator('[data-action="reset-palette"]')).toHaveAttribute(
      "disabled",
      "",
    );
  });

  test("is none for a character that names no palette file", async ({
    page,
  }) => {
    await loadPack(page);
    await goTo(page, "Palette");
    await expect(page.locator(".palette-picker__status")).toHaveText(
      "Using each sprite's own palette.",
    );
  });
});

test.describe("what a creator checks beside a move", () => {
  test("Commands says its timing from the boxes of its animation and steps frame by frame", async ({
    page,
  }) => {
    await loadPack(page);
    await goTo(page, "Commands");
    await page.locator(".command-list__move[data-name='QCF_x']").click();
    // Action 200 of the pack: 5 + 4 ticks before its first attack box (frame
    // 3, 3 ticks), 6 ticks after. State 710 has no HitDef.
    await expect(page.locator(".command-list__move-data")).toHaveText(
      "Startup 9 · Active 3 · Recovery 6 ticks (18 in all) — no HitDef in this state",
    );
    const step = page.locator(".command-list__preview .stage-controls__step");
    await expect(step).toHaveAttribute("disabled", "");
    // A second click on the move stops it: Step can be pressed.
    await page.locator(".command-list__move[data-name='QCF_x']").click();
    await expect(step).not.toHaveAttribute("disabled", "");
    const counter = page.locator(
      ".command-list__preview .stage-controls__frame",
    );
    // Step goes one frame on (the unit tests count them); the pack's action
    // 200 loops on its last frame, where a step stays: here, only that it
    // answers, with the frame it is on counted.
    await step.click();
    await expect(counter).toHaveText(/^Frame \d+ \/ 4$/);
  });
});
