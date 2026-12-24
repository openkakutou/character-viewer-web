// The characteristics panel (backlog item 004): the app's first real
// content screen, proving the full load pipeline (file input → WASM
// bridge → typed data → UI) end to end. Appears inline, automatically,
// right after a character finishes loading — no tab/sidebar navigation
// yet, see .vibe/decisions/005-characteristics-panel-inline-no-tab-navigation-yet.md.
import { t } from "../i18n/i18n.ts";
import { createInfoTooltip } from "../preferences/info-tooltip.ts";
import { createLink } from "../shell/navigation.ts";
import type { SectionNavigation } from "../shell/navigation.ts";
import type { CharacterData, StateFileReport } from "../wasm/types.ts";

/**
 * `renderCharacteristicsPanel` has no state/subscription of its own beyond
 * the beginner-mode tooltip (backlog item 022) -- torn down at the top of
 * every call, before a fresh one is made, so a previous call's subscription
 * never accumulates. Every other locale/character-driven redraw in this app
 * already needs this same "torn down at top of render" shape; see
 * .vibe/decisions/019-i18n-integration-approach.md.
 */
let currentDestroyStatedefTooltip: (() => void) | undefined;

/**
 * Renders the characteristics panel into `root`, replacing its previous
 * content. `character === null` (nothing loaded yet) renders nothing.
 * Calling this again with a different character fully replaces the
 * previous one's data — no stale values remain.
 */
export interface CharacteristicsPanelOptions {
  /** Makes each state number a link to the state in Commands, where there is something to open. */
  navigation?: SectionNavigation;
}

export function renderCharacteristicsPanel(
  root: HTMLElement,
  character: CharacterData | null,
  options: CharacteristicsPanelOptions = {},
): void {
  currentDestroyStatedefTooltip?.();
  currentDestroyStatedefTooltip = undefined;
  root.replaceChildren();
  if (character === null) return;

  const panel = document.createElement("div");
  panel.className = "characteristics-panel";

  // The character's name is this section's heading, its author the one
  // line of description under it (omitted when the .def has none).
  const header = document.createElement("wuik-section-header");
  header.className = "characteristics-panel__header";
  header.setAttribute("heading", character.name);
  const trimmedAuthor = character.author.trim();
  if (trimmedAuthor !== "") {
    header.setAttribute(
      "description",
      t("characteristicsPanel.authorLabel", "Author: {{name}}", {
        name: trimmedAuthor,
      }),
    );
  }

  const totalSpriteCount = character.sprites.reduce(
    (sum, group) => sum + group.sprites.length,
    0,
  );

  const statsPanel = document.createElement("wuik-panel");
  statsPanel.className = "characteristics-panel__stats-panel";
  const stats = document.createElement("dl");
  stats.className = "characteristics-panel__stats";
  statsPanel.appendChild(stats);
  stats.append(
    buildStat(
      "animations",
      t("characteristicsPanel.animationsLabel", "Animations"),
      character.animations.length,
    ),
    buildStat(
      "sprites",
      t("characteristicsPanel.spritesLabel", "Sprites"),
      totalSpriteCount,
    ),
  );

  const statesSection = document.createElement("wuik-panel");
  statesSection.className = "characteristics-panel__states";

  const sortedStateNumbers = character.stateDefs
    .map((stateDef) => stateDef.number)
    .sort((a, b) => a - b);

  const heading = document.createElement("h3");
  heading.slot = "header";
  heading.textContent = t(
    "characteristicsPanel.statesHeading",
    "States ({{count}})",
    {
      count: String(sortedStateNumbers.length),
    },
  );
  statesSection.appendChild(heading);

  // Beginner-mode tooltip (backlog item 022): explains "Statedef" -- a
  // direct child of the heading rather than a new wrapping element, so
  // there is no extra block box for the browser's real flex layout to
  // round differently (an earlier wrapping-`<div>` version shifted this
  // panel's overall height by a real, if sub-pixel, amount, caught only via
  // real-browser visual-regression verification, never jsdom). `heading`
  // itself becomes the flex row (`.characteristics-panel__states h3` in
  // style.css) so the icon aligns beside the text without inflating the
  // line's own height; it takes zero space while `hidden` regardless. Torn
  // down (unsubscribed) at the top of every future call to this function,
  // see currentDestroyStatedefTooltip above.
  const statedefTooltip = createInfoTooltip(
    t(
      "characteristicsPanel.tooltipStatedefText",
      "A named mode of the character's behavior — standing, an attack, a hit reaction…",
    ),
    t("characteristicsPanel.tooltipStatedefLabel", "What is a Statedef?"),
  );
  currentDestroyStatedefTooltip = statedefTooltip.destroy;
  heading.appendChild(statedefTooltip.element);

  if (sortedStateNumbers.length === 0) {
    const empty = document.createElement("p");
    empty.className = "characteristics-panel__states-empty";
    empty.textContent = t(
      "characteristicsPanel.statesEmpty",
      "No Statedefs found.",
    );
    statesSection.appendChild(empty);
  } else {
    const list = document.createElement("ul");
    list.className = "characteristics-panel__states-list";
    for (const number of sortedStateNumbers) {
      const item = document.createElement("li");
      const tag = document.createElement("wuik-tag");
      tag.appendChild(
        createLink(
          options.navigation,
          { section: "commands", state: number },
          String(number),
          `characteristics:state:${number}`,
        ),
      );
      item.appendChild(tag);
      list.appendChild(item);
    }
    statesSection.appendChild(list);
  }

  const filesSection = buildFilesSection(character);
  const stateFilesSection = buildStateFilesSection(character);

  panel.append(header, statsPanel, statesSection);
  if (filesSection !== null) panel.append(filesSection);
  if (stateFilesSection !== null) panel.append(stateFilesSection);
  root.appendChild(panel);
}

/**
 * Builds the "Files" section listing the referenced `.def [Files]` metadata
 * (sprite/animation/sound/command/constants/state files) as labeled,
 * basename-only entries — never the full path (see
 * .vibe/decisions/014-characteristics-panel-full-metadata-scope.md).
 * `palettes` is deliberately not repeated here; it already has its own
 * display in the palette picker. Returns `null` (render nothing) when no
 * field has a value, rather than an empty section.
 */
function buildFilesSection(character: CharacterData): HTMLElement | null {
  const entries: Array<{ label: string; value: string }> = [
    {
      label: t("characteristicsPanel.spriteFileLabel", "Sprite file"),
      value: character.spriteFile,
    },
    {
      label: t("characteristicsPanel.modelFileLabel", "Model file"),
      value: character.model ?? "",
    },
    {
      label: t("characteristicsPanel.animationFileLabel", "Animation file"),
      value: character.animationFile,
    },
    {
      label: t("characteristicsPanel.soundFileLabel", "Sound file"),
      value: character.soundFile,
    },
    {
      label: t("characteristicsPanel.commandFileLabel", "Command file"),
      value: character.commandFile,
    },
    {
      label: t("characteristicsPanel.constantsFileLabel", "Constants file"),
      value: character.constantsFile,
    },
    // The "State files" section says more of them, when the loader knew.
    ...(hasStateFileReports(character) ? [] : character.stateFiles).map(
      (value) => ({
        label: t("characteristicsPanel.stateFileLabel", "State file"),
        value,
      }),
    ),
  ]
    .map((entry) => ({ label: entry.label, value: basename(entry.value) }))
    .filter((entry) => entry.value !== "");

  if (entries.length === 0) return null;

  const section = document.createElement("wuik-panel");
  section.className = "characteristics-panel__files";

  const heading = document.createElement("h3");
  heading.slot = "header";
  heading.textContent = t("characteristicsPanel.filesHeading", "Files");
  section.appendChild(heading);

  const list = document.createElement("dl");
  list.className = "characteristics-panel__files-list";
  for (const entry of entries) {
    list.appendChild(buildFileEntry(entry.label, entry.value));
  }
  section.appendChild(list);

  return section;
}

function hasStateFileReports(character: CharacterData): boolean {
  return (character.stateFileReports ?? []).length > 0;
}

function stateFileStatusText(report: StateFileReport): string {
  switch (report.status) {
    case "read":
      return t("characteristicsPanel.stateFileRead", "read");
    case "not-in-folder":
      return t(
        "characteristicsPanel.stateFileNotInFolder",
        "not in the folder",
      );
    case "error":
      return t(
        "characteristicsPanel.stateFileError",
        "could not be parsed: {{message}}",
        { message: report.message ?? "" },
      );
    case "unreadable":
      return t(
        "characteristicsPanel.stateFileUnreadable",
        "could not be read: {{message}}",
        { message: report.message ?? "" },
      );
    case "ambiguous":
      return t(
        "characteristicsPanel.stateFileAmbiguous",
        "none read, {{count}} files share this name: {{files}}",
        {
          count: spelledCount(report.candidates?.length ?? 0),
          files: (report.candidates ?? []).join(", "),
        },
      );
  }
}

/** "two" for 2, else the number: the line reads "two files share this name". */
function spelledCount(count: number): string {
  if (count === 2) return t("characteristicsPanel.two", "two");
  return String(count);
}

/**
 * Builds the "State files" section: one line per state file the `.def` names
 * (`st`, `stN`, `stcommon`), with what became of it. A file the folder does
 * not hold is a fact, not a problem (Ikemen GO takes the engine's own
 * `common1.cns` from its `data/` folder); a file that could not be parsed or
 * read, or whose name two files share, is marked as a problem, and none of
 * them hides the others. `null` when the `.def` names none.
 */
function buildStateFilesSection(character: CharacterData): HTMLElement | null {
  const reports = character.stateFileReports ?? [];
  if (reports.length === 0) return null;

  const section = document.createElement("wuik-panel");
  section.className = "characteristics-panel__state-files";

  const heading = document.createElement("h3");
  heading.slot = "header";
  heading.textContent = t(
    "characteristicsPanel.stateFilesHeading",
    "State files",
  );
  section.appendChild(heading);

  const list = document.createElement("ul");
  list.className = "characteristics-panel__state-files-list";
  for (const report of reports) {
    const item = document.createElement("li");
    item.className = "characteristics-panel__state-file";
    const problem =
      report.status === "error" ||
      report.status === "unreadable" ||
      report.status === "ambiguous";
    if (problem) {
      item.classList.add("characteristics-panel__state-file--problem");
    }
    const name = report.file ?? basename(report.path);
    item.textContent = `${report.key}: ${name}, ${stateFileStatusText(report)}`;
    list.appendChild(item);
  }
  section.appendChild(list);
  return section;
}

function buildFileEntry(label: string, value: string): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "characteristics-panel__files-item";

  const dt = document.createElement("dt");
  dt.textContent = `${label}: `;

  const dd = document.createElement("dd");
  dd.textContent = value;

  wrapper.append(dt, dd);
  return wrapper;
}

/**
 * Returns the final path segment of `path` (splitting on either `/` or
 * `\`), trimmed — never the full path, which could be long or
 * directory-prefixed in a real character's `.def` file. Returns `""` for a
 * blank/whitespace-only or empty path, so an empty metadata field degrades
 * to "nothing to show" rather than an empty string surviving as a
 * displayed, meaningless entry.
 */
function basename(path: string): string {
  const trimmed = path.trim();
  if (trimmed === "") return "";
  const segments = trimmed.split(/[/\\]/).filter((segment) => segment !== "");
  return segments.length === 0 ? "" : segments[segments.length - 1];
}

function buildStat(
  modifier: string,
  label: string,
  value: number,
): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = `characteristics-panel__stat characteristics-panel__stat--${modifier}`;

  const dt = document.createElement("dt");
  dt.textContent = label;

  const dd = document.createElement("dd");
  dd.textContent = String(value);

  wrapper.append(dt, dd);
  return wrapper;
}
