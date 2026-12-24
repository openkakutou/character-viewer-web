import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Page, expect } from "@playwright/test";
import { snd, wav } from "../../src/sounds/snd-fixtures.ts";

// What the real-browser specs of the sections share: the fixture pack with a
// `.cmd`, a `.snd` and one state made for them, loaded through the real folder
// picker.

export const packDir = path.resolve(
  import.meta.dirname,
  "fixtures",
  "character-pack",
);

/**
 * State 710 plays animation 200 (frames of 5, 4, 3 and 6 ticks) and two
 * sounds: the long one (5 s) when its second frame is shown, the short one
 * (0.5 s) at tick 9; a third sound depends on a condition. A command leads to
 * it.
 */
export const CUES_CNS = `[Statedef 710]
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

export const CUES_CMD = `[Command]
name = "QCF_x"
command = ~D, DF, F, x

[Statedef -1]

[State -1, To the move]
type = ChangeState
value = 710
trigger1 = command = "QCF_x"
`;

export async function loadPack(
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

export async function goTo(page: Page, label: string): Promise<void> {
  await page.getByRole("tab", { name: label }).click();
}
