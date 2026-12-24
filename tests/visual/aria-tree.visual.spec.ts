import { expect, test } from "@playwright/test";
import { goTo, loadPack } from "./support.ts";

/**
 * The accessibility tree of each of the seven sections (kit 0.28 keeps its
 * own the same way): what a screen reader is given, named and ordered. The
 * baselines are YAML files next to this spec; a change of the tree shows as a
 * diff to read, not as pixels. The fixture pack has a `.cmd`, a `.snd` and a
 * state that plays a sound, so that no section is empty.
 */
const SECTIONS = [
  "Characteristics",
  "Palette",
  "Sprites",
  "Animation",
  "In-game preview",
  "Commands",
  "Sounds",
  "Checks",
] as const;

test.describe("the accessibility tree of a section", () => {
  for (const section of SECTIONS) {
    test(`${section} keeps its names, roles and order`, async ({ page }) => {
      await loadPack(page);
      await goTo(page, section);
      if (section === "Sounds") {
        await expect(
          page.locator(".sound-browser__sound").first(),
        ).toBeVisible();
      }
      if (section === "Commands") {
        await expect(page.locator(".command-list__move").first()).toBeVisible();
      }
      const panel = page.locator("wuik-tab-panel:not([hidden])");
      await expect(panel).toMatchAriaSnapshot({
        name: `${section.toLowerCase().replace(/[^a-z]+/g, "-")}.aria.yml`,
      });
    });
  }
});
