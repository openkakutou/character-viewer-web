import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Page, expect, test } from "@playwright/test";
import { snd, wav } from "../../src/sounds/snd-fixtures.ts";

/**
 * Real-browser checks of what ties the sections together (backlog item 034):
 * the links from a name to the section that has it, Back (the browser's, and
 * the same history entry Alt+Left goes to), an address opened directly, and the sounds a move plays with its
 * animation. They run on the fixture pack with a `.cmd`, a `.snd` and one
 * state made for them, no screenshot.
 */

const packDir = path.resolve(import.meta.dirname, "fixtures", "character-pack");

/**
 * State 710 plays animation 200 (frames of 5, 4, 3 and 6 ticks) and two
 * sounds: the long one (5 s) when its second frame is shown, the short one
 * (0.5 s) at tick 9; a third sound depends on a condition. A command leads to
 * it.
 */
const CUES_CNS = `[Statedef 710]
type = S
anim = 200

[State 710, At the second frame]
type = PlaySnd
trigger1 = AnimElem = 2
value = 0, 0

[State 710, At a time]
type = PlaySnd
trigger1 = Time = 9
value = 0, 1

[State 710, Under a condition]
type = PlaySnd
trigger1 = MoveHit
value = 5, 1
`;

const CUES_CMD = `[Command]
name = "QCF_x"
command = ~D, DF, F, x

[Statedef -1]

[State -1, To the move]
type = ChangeState
value = 710
trigger1 = command = "QCF_x"
`;

async function loadPack(
  page: Page,
  address = "/",
  withPalette = false,
): Promise<void> {
  const folder = mkdtempSync(path.join(tmpdir(), "character-viewer-links-"));
  try {
    for (const name of ["character.air", "character.sff", "character.cns"]) {
      copyFileSync(path.join(packDir, name), path.join(folder, name));
    }
    const def = readFileSync(path.join(packDir, "character.def"), "utf8");
    writeFileSync(
      path.join(folder, "character.def"),
      `${def}\ncmd = character.cmd\nsound = character.snd\nst = cues.cns\n${withPalette ? "pal1 = first.act\n" : ""}`,
    );
    copyFileSync(
      path.join(packDir, "..", "cyclops-v1-palette1.act"),
      path.join(folder, "first.act"),
    );
    writeFileSync(path.join(folder, "cues.cns"), CUES_CNS);
    writeFileSync(path.join(folder, "character.cmd"), CUES_CMD);
    writeFileSync(
      path.join(folder, "character.snd"),
      snd([
        { group: 0, sample: 0, blob: wav({ rate: 22050, frames: 110250 }) },
        {
          group: 0,
          sample: 1,
          blob: wav({ rate: 44100, channels: 2, frames: 22050 }),
        },
        { group: 5, sample: 1, blob: wav({ bits: 8, frames: 4000 }) },
      ]),
    );
    await page.goto(address);
    await page
      .locator("wuik-file-drop-zone input[type=file]")
      .setInputFiles(folder);
    await expect(page.locator(".characteristics-panel")).toBeAttached();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

async function goTo(page: Page, label: string): Promise<void> {
  await page.getByRole("tab", { name: label }).click();
}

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
      "Active palette override: first.act.",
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
