import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { waitForVisualReady } from "@openkakutou/web-ui-kit/testing/visual-preset";
import { expect, test } from "@playwright/test";
import { snd, wav } from "../../src/sounds/snd-fixtures.ts";

/**
 * Visual-regression baselines for this app's three real rendered surfaces
 * (backlog item 019) -- the sprite browser's decoded sprite preview, the
 * animation player's collision-box (Clsn) overlay on and off, and the
 * palette picker's live-recolored preview -- all driven through the app's
 * real folder-picker input against a vendored fixture pack, never a blank
 * or default state. See
 * .vibe/decisions/020-visual-regression-fixture-pairs-def-with-existing-wasm-testdata.md
 * for why the fixture pairs a hand-authored `.def` with this repo's own
 * existing, already WASM-verified `.sff`/`.air`/`.cns` fixtures instead of a
 * separately-authored sprite/animation set.
 */

// A real folder (character.def + byte-for-byte copies of this repo's own
// existing real src/wasm/testdata fixtures) uploaded via Playwright's
// directory-upload support, since the real app only accepts a folder
// through its `<input webkitdirectory>` picker.
const characterPackDir = path.resolve(
  import.meta.dirname,
  "fixtures",
  "character-pack",
);

// A real, valid 768-byte external palette, already vendored elsewhere in
// this org (`character`'s and `sff`'s own WASM testdata) for the same
// "external .act override" purpose -- reused here rather than authoring a
// second one. Confirmed once (see this item's own development notes) to
// visibly recolor the fixture sprite: applying it to character.sff's
// sprite (0,0) changes 3204 of its 5871 pixels' RGB.
const overridePaletteFile = path.resolve(
  import.meta.dirname,
  "fixtures",
  "cyclops-v1-palette1.act",
);

/**
 * Loads the fixture character through the real folder picker and waits for
 * the workspace shell to mount. The shell always lands on the
 * Characteristics section first (`workspace-shell.ts`'s own convention, no
 * programmatic way to change it) -- every other section stays `hidden`
 * until a test explicitly switches to it via `switchToSection`.
 */
async function loadFixtureCharacter(
  page: import("@playwright/test").Page,
): Promise<void> {
  await page.goto("/");
  await page
    .locator("wuik-file-drop-zone input[type=file]")
    .setInputFiles(characterPackDir);
  await expect(page.locator(".characteristics-panel")).toBeVisible();
}

/** Switches to the sidebar section labelled `label` (`<wuik-tabs>` has no supported id-based API -- driven by its rendered tab button text, same as a real user would). */
async function switchToSection(
  page: import("@playwright/test").Page,
  label: string,
): Promise<void> {
  await page.getByRole("tab", { name: label }).click();
}

test.describe("sprite browser", () => {
  test("matches its baseline after expanding a group and decoding a real sprite", async ({
    page,
  }) => {
    await loadFixtureCharacter(page);
    await switchToSection(page, "Sprites");

    const group = page.locator(".sprite-browser__group").first();
    await group.locator(".sprite-browser__group-toggle").click();
    // The fixture pack's one sprite (group 0, image 0) -- the only row in
    // this expanded group.
    await group.locator(".sprite-browser__sprite").first().click();

    const preview = page.locator(".sprite-browser__preview");
    await expect(preview.locator(".sprite-browser__canvas")).toBeVisible();

    await waitForVisualReady(page);
    await expect(preview).toHaveScreenshot("sprite-browser-decoded-sprite.png");
  });
});

test.describe("animation player", () => {
  test("matches its baseline on the loaded frame without the collision overlay", async ({
    page,
  }) => {
    await loadFixtureCharacter(page);
    await switchToSection(page, "Animation");

    const stage = page.locator(".animation-player__stage");
    await expect(stage.locator(".animation-player__canvas")).toBeVisible();

    await waitForVisualReady(page);
    await expect(stage).toHaveScreenshot("animation-player-no-clsn.png");
  });

  test("matches its baseline on the same frame with the collision overlay on", async ({
    page,
  }) => {
    await loadFixtureCharacter(page);
    await switchToSection(page, "Animation");

    const stage = page.locator(".animation-player__stage");
    await expect(stage.locator(".animation-player__canvas")).toBeVisible();

    await page.locator(".animation-player__collision").click();

    await waitForVisualReady(page);
    await expect(stage).toHaveScreenshot("animation-player-with-clsn.png");
  });
});

test.describe("animation list", () => {
  test("matches its baseline in the dark theme, with the group of the first animation open", async ({
    page,
  }) => {
    await loadFixtureCharacter(page);
    await switchToSection(page, "Animation");

    const list = page.locator(".animation-list");
    await expect(list.locator(".animation-list__row").first()).toBeVisible();

    await waitForVisualReady(page);
    await expect(list).toHaveScreenshot("animation-list-dark.png");
  });

  test.describe("with a system that prefers light", () => {
    test.use({ colorScheme: "light" });

    test("follows the system's theme, and matches its baseline in light", async ({
      page,
    }) => {
      await loadFixtureCharacter(page);
      await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
      await switchToSection(page, "Animation");

      const list = page.locator(".animation-list");
      await expect(list.locator(".animation-list__row").first()).toBeVisible();

      await waitForVisualReady(page);
      await expect(list).toHaveScreenshot("animation-list-light.png");
    });

    test("switches to dark with the toolbar switch and remembers it after a reload", async ({
      page,
    }) => {
      await loadFixtureCharacter(page);
      await page.locator("wuik-theme-switch").click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    });
  });

  test("filters the list as a number is typed and finds a row by it", async ({
    page,
  }) => {
    await loadFixtureCharacter(page);
    await switchToSection(page, "Animation");

    const rows = page.locator(".animation-list__row:visible");
    await page.locator(".animation-list__search input").fill("zzz");
    await expect(rows).toHaveCount(0);
    await expect(page.locator(".animation-list__empty")).toBeVisible();
    await page.locator(".animation-list__search input").fill("201");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("201");
  });
});

/**
 * Loads the fixture character with a command file: a folder made for the test
 * from the pack's own files, the `.def` of the pack with the `cmd` line it
 * lacks, and `fixtures/character.cmd` (the file input takes a folder path).
 */
async function loadFixtureCharacterWithCommands(
  page: import("@playwright/test").Page,
): Promise<void> {
  const folder = mkdtempSync(path.join(tmpdir(), "character-viewer-cmd-"));
  try {
    for (const name of ["character.air", "character.sff", "character.cns"]) {
      copyFileSync(path.join(characterPackDir, name), path.join(folder, name));
    }
    const def = readFileSync(
      path.join(characterPackDir, "character.def"),
      "utf8",
    );
    writeFileSync(
      path.join(folder, "character.def"),
      `${def}\ncmd = character.cmd\n`,
    );
    copyFileSync(
      path.join(characterPackDir, "..", "character.cmd"),
      path.join(folder, "character.cmd"),
    );
    await page.goto("/");
    await page
      .locator("wuik-file-drop-zone input[type=file]")
      .setInputFiles(folder);
    await expect(page.locator(".characteristics-panel")).toBeVisible();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test.describe("commands", () => {
  async function openMove(page: import("@playwright/test").Page, name: string) {
    await loadFixtureCharacterWithCommands(page);
    await switchToSection(page, "Commands");
    const row = page.locator(`.command-list__move[data-name="${name}"]`);
    await expect(row).toBeVisible();
    await row.click();
    await expect(page.locator(".command-list__detail")).toBeVisible();
    return row;
  }

  test("matches its baseline in the dark theme with the legend and the engine's commands open", async ({
    page,
  }) => {
    await loadFixtureCharacterWithCommands(page);
    await switchToSection(page, "Commands");
    await page.locator(".command-list__legend summary").click();
    await page
      .locator(".command-list__group-toggle", {
        hasText: "Common to every character",
      })
      .click();
    await expect(
      page.locator('.command-list__move[data-name="holdfwd"]'),
    ).toBeVisible();
    await waitForVisualReady(page);
    await expect(page.locator(".command-list__body")).toHaveScreenshot(
      "commands-dark.png",
    );
  });

  test("plays the animation of the state a move leads to", async ({ page }) => {
    await openMove(page, "QCF_x");
    // Action 200 of the pack lists sprites its sheet lacks (0,2 and 0,3), and
    // loops on the last frame: the stage shows frames 0,0 and 0,1 for about
    // 150 ms and then the error of the missing sprite, for good. A test that
    // waits for the canvas to be visible depends on that window; the canvas
    // keeps the size of the sprite it drew, which does not go away.
    await expect(page.locator(".command-list__canvas")).toHaveAttribute(
      "width",
      /^\d+$/,
    );
    await expect(page.locator(".command-list__now-playing")).toHaveText(
      "Now playing: State 200 \u2014 Animation 200",
    );
  });

  test.describe("with a system that prefers light", () => {
    test.use({ colorScheme: "light" });

    test("matches its baseline in the light theme with a move of two inputs", async ({
      page,
    }) => {
      await openMove(page, "TripleKFPalm");
      await waitForVisualReady(page);
      await expect(page.locator(".command-list__body")).toHaveScreenshot(
        "commands-light.png",
      );
    });
  });

  test("folds the engine's commands apart and finds a move by the usual name of its motion", async ({
    page,
  }) => {
    await loadFixtureCharacterWithCommands(page);
    await switchToSection(page, "Commands");
    const hold = page.locator('.command-list__move[data-name="holdfwd"]');
    await expect(hold).toBeHidden();

    await page.locator(".command-list__search input").fill("qcf");
    const rows = page.locator(".command-list__move:visible");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("QCF_x");
    await page.locator(".command-list__search input").fill("state 3000");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("TripleKFPalm");
  });

  test("says so when the character has no command file", async ({ page }) => {
    await loadFixtureCharacter(page);
    await switchToSection(page, "Commands");
    await expect(page.locator(".command-list__notice")).toContainText(
      "This character has no command file.",
    );
  });
});

/**
 * Loads the fixture character with a sound file and a state file that plays
 * one of its sounds: a folder made for the test from the pack's own files, a
 * `.snd` of four hand-made sounds (one that cannot be decoded), and
 * `fixtures/character-sounds.cns`.
 */
async function loadFixtureCharacterWithSounds(
  page: import("@playwright/test").Page,
): Promise<void> {
  const folder = mkdtempSync(path.join(tmpdir(), "character-viewer-snd-"));
  try {
    for (const name of ["character.air", "character.sff", "character.cns"]) {
      copyFileSync(path.join(characterPackDir, name), path.join(folder, name));
    }
    const def = readFileSync(
      path.join(characterPackDir, "character.def"),
      "utf8",
    );
    writeFileSync(
      path.join(folder, "character.def"),
      `${def}\nsound = character.snd\nst = character-sounds.cns\n`,
    );
    copyFileSync(
      path.join(characterPackDir, "..", "character-sounds.cns"),
      path.join(folder, "character-sounds.cns"),
    );
    writeFileSync(
      path.join(folder, "character.snd"),
      snd([
        { group: 0, sample: 0, blob: wav({ rate: 22050, frames: 110250 }) },
        {
          group: 0,
          sample: 1,
          blob: wav({ rate: 44100, channels: 2, frames: 22050 }),
        },
        { group: 5, sample: 0, blob: wav({ tag: 85 }) },
        { group: 5, sample: 1, blob: wav({ bits: 8, frames: 4000 }) },
      ]),
    );
    await page.goto("/");
    await page
      .locator("wuik-file-drop-zone input[type=file]")
      .setInputFiles(folder);
    await expect(page.locator(".characteristics-panel")).toBeVisible();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test.describe("sounds", () => {
  async function openSounds(page: import("@playwright/test").Page) {
    await loadFixtureCharacterWithSounds(page);
    await switchToSection(page, "Sounds");
    await expect(page.locator(".sound-browser__sound").first()).toBeVisible();
  }

  test("matches its baseline in the dark theme, the first sound chosen but not played", async ({
    page,
  }) => {
    await openSounds(page);
    await page
      .locator(".sound-browser__group-toggle", { hasText: "Group 5" })
      .click();
    await waitForVisualReady(page);
    await expect(page.locator(".sound-browser__body")).toHaveScreenshot(
      "sounds-dark.png",
    );
  });

  test.describe("with a system that prefers light", () => {
    test.use({ colorScheme: "light" });

    test("matches its baseline in the light theme, with the sound that cannot be decoded chosen", async ({
      page,
    }) => {
      await openSounds(page);
      await page
        .locator(".sound-browser__group-toggle", { hasText: "Group 5" })
        .click();
      await page
        .locator('.sound-browser__sound[data-group="5"][data-sample="0"]')
        .click();
      await expect(page.locator(".sound-browser__status")).toContainText(
        "cannot be played",
      );
      await waitForVisualReady(page);
      await expect(page.locator(".sound-browser__body")).toHaveScreenshot(
        "sounds-light.png",
      );
    });
  });

  test("plays a sound at the click, with the real snd decoder, and stops it with Escape", async ({
    page,
  }) => {
    await openSounds(page);
    await page
      .locator('.sound-browser__sound[data-group="0"][data-sample="0"]')
      .click();
    await expect(page.locator(".sound-browser__status")).toHaveText(
      "Playing 0, 0",
    );
    await expect(page.locator(".sound-browser__played-by")).toHaveText(
      "Played by state 700.",
    );
    await page.keyboard.press("Escape");
    await expect(page.locator(".sound-browser__status")).toHaveText("");
    await expect(page.locator(".sound-browser__play")).toContainText("Play");
  });

  test("keeps the volume from one visit to the next", async ({ page }) => {
    await openSounds(page);
    const slider = page.locator(".sound-browser__volume input");
    await slider.fill("35");
    await page.reload();
    await loadFixtureCharacterWithSounds(page);
    await switchToSection(page, "Sounds");
    await expect(page.locator(".sound-browser__volume input")).toHaveValue(
      "35",
    );
  });

  test("says a character with no sound file has none", async ({ page }) => {
    await loadFixtureCharacter(page);
    await switchToSection(page, "Sounds");
    await expect(page.locator(".sound-browser__notice")).toContainText(
      "This character has no sound file.",
    );
  });
});

test.describe("launch screen", () => {
  test("the launch screen offers the theme and the language, and both stay once a character is open", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.locator("wuik-theme-switch").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.locator("wuik-locale-switcher select").selectOption("fr");
    await expect(page.locator(".launch-screen__intro")).toContainText(
      "Explorez les sprites",
    );

    await page
      .locator("wuik-file-drop-zone input[type=file]")
      .setInputFiles(characterPackDir);
    await expect(page.locator(".characteristics-panel")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(
      page.getByRole("tab", { name: "Caractéristiques" }),
    ).toBeVisible();
  });
});

test.describe("palette picker", () => {
  test("recolors the sprite browser's preview live after applying a real .act override", async ({
    page,
  }) => {
    await loadFixtureCharacter(page);
    await switchToSection(page, "Sprites");

    const group = page.locator(".sprite-browser__group").first();
    await group.locator(".sprite-browser__group-toggle").click();
    await group.locator(".sprite-browser__sprite").first().click();
    const preview = page.locator(".sprite-browser__preview");
    await expect(preview.locator(".sprite-browser__canvas")).toBeVisible();

    await switchToSection(page, "Palette");
    await page
      .locator(".palette-picker__upload-button input[type=file]")
      .setInputFiles(overridePaletteFile);
    await expect(page.locator(".palette-picker__status")).toContainText(
      "cyclops-v1-palette1.act",
    );

    // Back to the sprite browser: setPaletteOverride re-resolves the
    // already-selected sprite in place, so the same preview now shows the
    // recolored pixels.
    await switchToSection(page, "Sprites");
    await expect(preview.locator(".sprite-browser__canvas")).toBeVisible();

    await waitForVisualReady(page);
    await expect(preview).toHaveScreenshot(
      "sprite-browser-recolored-preview.png",
    );
  });
});
