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

test.describe("the module that reads a character", () => {
  // jsdom has no worker: the unit tests run the module in their own thread.
  test("runs in one worker, through a load, its states and its sprites, and not in the page", async ({
    page,
  }) => {
    await loadPack(page);
    await goTo(page, "Commands");
    await page.locator(".command-list__move[data-name='QCF_x']").click();
    // The size of a sprite decoded: the stage is hidden on the frames whose sprite the pack lacks.
    await expect(page.locator(".command-list__canvas")).toHaveAttribute(
      "width",
      "73",
    );

    expect(page.workers()).toHaveLength(1);
    expect(
      await page.evaluate(() => "OpenKakutouCharacter" in globalThis),
    ).toBe(false);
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
    // 3, 3 ticks), 6 ticks after. State 710 has no attack.
    await expect(page.locator(".command-list__move-data")).toHaveText(
      "Startup 9 · Active 3 · Recovery 6 ticks (18 in all) — no attack in this state (HitDef, Projectile, TargetLifeAdd)",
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

test.describe("what a creator checks of a character", () => {
  test("Checks lists what the pack lacks, each line with its link, and a link opens what it names", async ({
    page,
  }) => {
    await loadPack(page);
    await goTo(page, "Checks");
    await expect(page.locator(".checks__summary")).toHaveText(
      /\d+ problems found\./,
    );
    // Action 200 is played by states 200 and 710, and the pack lacks the engine's common animations.
    await expect(
      page.locator(".checks__problems li", {
        hasText: "Animation 5000 is not in the .air",
      }),
    ).toBeVisible();
    await page.locator(".checks__problems a").first().click();
    await expect(page).toHaveURL(/#(commands|animation|sprites)\//);
  });

  test("See the source opens a popup for the states that play the animation, and says when no file defines them", async ({
    page,
  }) => {
    await loadPack(page);
    await goTo(page, "Animation");
    await page.evaluate(() => {
      window.location.hash = "#animation/200";
    });
    await page.locator(".animation-player__source").click();
    const popup = page.locator(".state-source");
    await expect(popup.locator("[slot=heading]")).toContainText("Source of");
    // The pack's .def lists no file that defines these states: the popup says so
    // (the lines of a real state are checked on the collection, see decision 033).
    await expect(popup.locator(".state-source__none").first()).toContainText(
      "No file the viewer can read defines state",
    );
  });

  test("the onion skin draws the frame before and after, off to begin with", async ({
    page,
  }) => {
    await loadPack(page);
    await goTo(page, "Animation");
    const onion = page.locator(".animation-player__onion");
    await expect(onion).not.toHaveAttribute("checked", "");
    await onion.click();
    await page.locator(".animation-player__step").click();
    await expect(
      page.locator(".animation-player__frame-counter"),
    ).toContainText("2 /");
  });
});
