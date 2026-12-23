// DOM component for backlog item 015 (folder selection as the sole
// character file input): a `<wuik-file-drop-zone directory>` taking a folder
// from its picker or a drag-and-drop (the kit walks a dropped folder itself),
// replacing item 003's 4-slot per-kind file picker/drop zone outright — see
// this backlog item's own Notes for why folder selection is the only way to
// reach sibling files in a browser. The multi-`.def` choice is a
// `<wuik-radio-group>` with a `<wuik-button>` to confirm it. Structure/
// state-machine shape (Phase, the multi-candidate picker, the "Choose a
// different folder" reset control) is ported from the sibling `*-editor`/
// `*-viewer-web` apps' own already-shipped folder input — see
// .vibe/decisions/017-folder-only-input-def-files-parse-and-ported-resolution.md.
import { onLocaleChange, t } from "../i18n/i18n.ts";
import type { CharacterData } from "../wasm/types.ts";
import {
  type CharacterFileInputOptions,
  type CharacterFolderLoadResult,
  EXTENSION_BY_KIND,
  loadCharacterFromChosenDef,
  loadCharacterFromFolderFiles,
} from "./character-file-input.ts";
import type { GatheredFile } from "./folder-entries.ts";

export interface CharacterFileInputViewOptions {
  /**
   * Called once the 4 required files have been resolved, read, and the
   * character successfully loaded. `sffBytes` is the same raw `.sff` bytes
   * just read, threaded through for a caller that needs to decode a
   * specific sprite's pixels later (`resolveSpritePixels`) — `character`'s
   * own metadata never carries pixel data. `folderFiles` is every file of
   * the folder the character came from, so a palette file the `.def` names
   * can be found in it later.
   */
  onLoaded: (
    character: CharacterData,
    sffBytes: Uint8Array,
    folderFiles: GatheredFile[],
  ) => void;
  /** Forwarded to the file-reading/WASM bridge layer; injectable for testing. */
  bridgeOptions?: CharacterFileInputOptions;
}

type Phase = "idle" | "loading" | "needs-selection" | "done";

type ErrorResult = Exclude<
  CharacterFolderLoadResult,
  { status: "success" | "needs-selection" }
>;

/**
 * The status line's current content, as data rather than a pre-formatted
 * string — retranslated in place on a locale change (backlog item 018) by
 * re-running `formatStatus` from whichever descriptor is currently active,
 * mirroring `character-editor`'s own identical `Status`-descriptor pattern.
 * See .vibe/decisions/019-i18n-integration-approach.md.
 */
type StatusDescriptor =
  | { kind: "idle" }
  | { kind: "reading-folder" }
  | { kind: "reading-file"; fileName: string }
  | { kind: "found-candidates"; count: number }
  | { kind: "character-loaded"; name: string }
  | { kind: "error"; result: ErrorResult };

function formatErrorMessage(result: ErrorResult): string {
  switch (result.status) {
    case "no-files":
      return t(
        "fileInput.errorNoFiles",
        "Couldn't read anything from the selected folder — your browser may not support folder selection here.",
      );
    case "no-candidate":
      return t(
        "fileInput.errorNoCandidate",
        "No .def file found in this folder — expected one like kfm.def.",
      );
    case "read-error":
      return t(
        "fileInput.errorReadFile",
        "Could not read {{fileName}}: {{message}}",
        { fileName: result.error.fileName, message: result.error.message },
      );
    case "bridge-error":
      return t(
        "fileInput.errorBridge",
        "Could not load character: {{message}}",
        {
          message: result.message,
        },
      );
    case "reference-not-found":
      return result.referencedName === ""
        ? t(
            "fileInput.errorReferenceMissingKind",
            "The selected .def doesn't reference a {{kind}} file at all.",
            { kind: EXTENSION_BY_KIND[result.kind] },
          )
        : t(
            "fileInput.errorReferenceNotFound",
            'The selected .def references "{{name}}" for its {{kind}} file, but that file wasn\'t found anywhere in the selected folder.',
            {
              name: result.referencedName,
              kind: EXTENSION_BY_KIND[result.kind],
            },
          );
    case "reference-ambiguous":
      return t(
        "fileInput.errorReferenceAmbiguous",
        'The selected .def references "{{name}}" for its {{kind}} file, but {{count}} files in the folder share that name — could not tell which one to use.',
        {
          name: result.referencedName,
          kind: EXTENSION_BY_KIND[result.kind],
          count: String(result.candidates.length),
        },
      );
  }
}

function formatStatus(descriptor: StatusDescriptor): string {
  switch (descriptor.kind) {
    case "idle":
      return "";
    case "reading-folder":
      return t("fileInput.statusReadingFolder", "Reading the selected folder…");
    case "reading-file":
      return t("fileInput.statusReadingFile", "Reading {{fileName}}…", {
        fileName: descriptor.fileName,
      });
    case "found-candidates":
      return t(
        "fileInput.statusFoundCandidates",
        "Found {{count}} .def files in the selected folder — pick which one is the character.",
        { count: String(descriptor.count) },
      );
    case "character-loaded":
      return t(
        "fileInput.statusCharacterLoaded",
        "Character loaded: {{name}}",
        {
          name: descriptor.name,
        },
      );
    case "error":
      return formatErrorMessage(descriptor.result);
  }
}

/**
 * `renderCharacterFileInput` is only ever really invoked once per launch
 * screen, but tests call it repeatedly on the same or a fresh root — torn
 * down at the top of every call, before a fresh one is made, so a
 * locale-change subscription from a previous call never accumulates or
 * fires against content no longer on the page. See
 * .vibe/decisions/019-i18n-integration-approach.md.
 */
let currentUnsubscribeLocaleChange: (() => void) | undefined;

/** Pairs each file the drop zone reports with its path relative to the picked folder's parent. */
function gatheredFilesFrom(detail: {
  files: File[];
  paths?: string[];
}): GatheredFile[] {
  return detail.files.map((file, index) => ({
    file,
    relativePath: detail.paths?.[index] ?? file.name,
  }));
}

/**
 * Renders the folder-based character input into `root`, replacing its
 * previous content.
 */
export function renderCharacterFileInput(
  root: HTMLElement,
  options: CharacterFileInputViewOptions,
): void {
  currentUnsubscribeLocaleChange?.();
  currentUnsubscribeLocaleChange = undefined;
  root.replaceChildren();

  let phase: Phase = "idle";
  let statusDescriptor: StatusDescriptor = { kind: "idle" };
  let isError = false;
  let selectedIndex: number | null = null;
  let lastGatheredFiles: GatheredFile[] = [];
  let lastCandidates: GatheredFile[] | null = null;

  const panel = document.createElement("div");
  panel.className = "file-input";

  const label = document.createElement("span");
  label.className = "file-input__label";
  label.textContent = t(
    "fileInput.label",
    "Select a character folder (containing its .def file, e.g. kfm.def)",
  );

  const hint = document.createElement("span");
  hint.className = "file-input__hint";
  hint.textContent = t(
    "fileInput.hint",
    "…or drag and drop a character folder here",
  );

  // Inside the zone, so a click on it bubbles to the zone's own click
  // handler and opens the same folder picker: no second picker to wire.
  const chooseButton = document.createElement("wuik-button");
  chooseButton.className = "file-input__choose";
  chooseButton.textContent = t("fileInput.chooseButton", "Choose a folder…");

  /**
   * The drop zone keeps its own "Selected: …" state with no way to clear it
   * from outside, so "Choose a different folder" mounts a fresh one.
   */
  function createDropZone(): HTMLElement {
    const zone = document.createElement("wuik-file-drop-zone");
    zone.className = "file-input__dropzone";
    zone.setAttribute("directory", "");
    zone.append(label, hint, chooseButton);
    zone.addEventListener("wuik-files-selected", (event) => {
      const detail = (event as CustomEvent<{ files: File[]; paths?: string[] }>)
        .detail;
      handleGathered(gatheredFilesFrom(detail));
    });
    return zone;
  }

  let dropZone = createDropZone();

  const selectionContainer = document.createElement("div");
  selectionContainer.className = "file-input__selection";
  selectionContainer.hidden = true;

  const status = document.createElement("div");
  status.className = "file-input__status";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  const resetButton = document.createElement("wuik-button");
  resetButton.setAttribute("variant", "ghost");
  resetButton.className = "file-input__reset";
  resetButton.dataset.action = "reset";
  resetButton.textContent = t(
    "fileInput.resetButton",
    "Choose a different folder",
  );
  resetButton.hidden = true;

  panel.append(dropZone, selectionContainer, status, resetButton);
  root.appendChild(panel);

  function render(): void {
    dropZone.toggleAttribute("disabled", phase === "loading");
    dropZone.classList.toggle(
      "file-input__dropzone--loading",
      phase === "loading",
    );
    status.classList.toggle("file-input__status--error", isError);
    status.textContent = formatStatus(statusDescriptor);
    resetButton.hidden = phase === "idle" || phase === "loading";
    selectionContainer.hidden = phase !== "needs-selection";
  }

  function resetToIdle(): void {
    phase = "idle";
    statusDescriptor = { kind: "idle" };
    isError = false;
    selectedIndex = null;
    lastCandidates = null;
    selectionContainer.replaceChildren();
    const freshDropZone = createDropZone();
    dropZone.replaceWith(freshDropZone);
    dropZone = freshDropZone;
    render();
    // The zone is a `role="button"` element inside the component's own
    // shadow root; the host itself is not focusable.
    freshDropZone.shadowRoot
      ?.querySelector<HTMLElement>('[role="button"]')
      ?.focus();
  }

  function renderSelection(candidates: GatheredFile[]): void {
    lastCandidates = candidates;
    selectionContainer.replaceChildren();
    selectedIndex = null;

    const legend = document.createElement("p");
    legend.className = "file-input__selection-legend";
    legend.textContent = t(
      "fileInput.whichFileLegend",
      "Which file is the character?",
    );

    const group = document.createElement("wuik-radio-group");
    group.className = "file-input__candidates";
    group.setAttribute(
      "label",
      t("fileInput.whichFileLegend", "Which file is the character?"),
    );

    const confirmButton = document.createElement("wuik-button");
    confirmButton.dataset.action = "confirm-selection";
    confirmButton.textContent = t(
      "fileInput.loadSelectedButton",
      "Load selected file",
    );
    confirmButton.toggleAttribute("disabled", true);

    candidates.forEach((candidate, index) => {
      const option = document.createElement("wuik-radio-option");
      option.setAttribute("value", String(index));
      option.textContent = candidate.relativePath;
      group.appendChild(option);
    });

    group.addEventListener("wuik-change", (event) => {
      selectedIndex = Number(
        (event as CustomEvent<{ value: string }>).detail.value,
      );
      confirmButton.toggleAttribute("disabled", false);
    });

    confirmButton.addEventListener("click", () => {
      if (selectedIndex === null) return;
      const chosen = candidates[selectedIndex];
      phase = "loading";
      statusDescriptor = { kind: "reading-file", fileName: chosen.file.name };
      isError = false;
      render();
      void finishLoading(
        loadCharacterFromChosenDef(
          chosen,
          lastGatheredFiles,
          options.bridgeOptions,
        ),
      );
    });

    selectionContainer.append(legend, group, confirmButton);
  }

  async function finishLoading(
    resultPromise: Promise<CharacterFolderLoadResult>,
  ): Promise<void> {
    const result = await resultPromise;

    if (result.status === "success") {
      phase = "done";
      isError = false;
      statusDescriptor = {
        kind: "character-loaded",
        name: result.character.name,
      };
      render();
      options.onLoaded(result.character, result.sffBytes, lastGatheredFiles);
      return;
    }

    if (result.status === "needs-selection") {
      phase = "needs-selection";
      isError = false;
      statusDescriptor = {
        kind: "found-candidates",
        count: result.candidates.length,
      };
      renderSelection(result.candidates);
      render();
      return;
    }

    phase = "done";
    isError = true;
    statusDescriptor = { kind: "error", result };
    render();
  }

  function handleGathered(files: GatheredFile[]): void {
    lastGatheredFiles = files;
    phase = "loading";
    isError = false;
    statusDescriptor = { kind: "reading-folder" };
    render();
    void finishLoading(
      loadCharacterFromFolderFiles(files, options.bridgeOptions),
    );
  }

  resetButton.addEventListener("click", () => {
    resetToIdle();
  });

  render();

  // Live locale switching (backlog item 018): the always-visible static
  // labels and the status line (from `statusDescriptor`, never a
  // pre-formatted string) retranslate in place; the multi-candidate
  // selection's own legend/button text is retranslated the same way,
  // without rebuilding the radio options, so an in-progress selection
  // survives a locale change untouched.
  currentUnsubscribeLocaleChange = onLocaleChange(() => {
    label.textContent = t(
      "fileInput.label",
      "Select a character folder (containing its .def file, e.g. kfm.def)",
    );
    hint.textContent = t(
      "fileInput.hint",
      "…or drag and drop a character folder here",
    );
    chooseButton.textContent = t("fileInput.chooseButton", "Choose a folder…");
    resetButton.textContent = t(
      "fileInput.resetButton",
      "Choose a different folder",
    );
    if (lastCandidates !== null) {
      const legendText = t(
        "fileInput.whichFileLegend",
        "Which file is the character?",
      );
      const legend = selectionContainer.querySelector(
        ".file-input__selection-legend",
      );
      if (legend) legend.textContent = legendText;
      selectionContainer
        .querySelector(".file-input__candidates")
        ?.setAttribute("label", legendText);
      const confirmButton = selectionContainer.querySelector(
        '[data-action="confirm-selection"]',
      );
      if (confirmButton) {
        confirmButton.textContent = t(
          "fileInput.loadSelectedButton",
          "Load selected file",
        );
      }
    }
    render();
  });
}
