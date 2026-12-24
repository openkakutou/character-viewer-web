import { onLocaleChange, t } from "../i18n/i18n.ts";
import {
  readFileAsBytes,
  resolveReferencedFile,
} from "../input/character-file-input.ts";
import type { GatheredFile } from "../input/folder-entries.ts";
import { createInfoTooltip } from "../preferences/info-tooltip.ts";
// The palette picker (backlog item 006): shows which `.act` palette files
// this character's `.def` references (informational only — this app never
// has their bytes, see below), and lets the user upload an external `.act`
// file to recolor the sprite browser/animation player's current preview.
// Only one recoloring mechanism the `character` WASM bridge actually
// supports is used: a single external palette override applied uniformly
// to whatever sprite is resolved next — there is no way to select an
// arbitrary *other* embedded palette bank without supplying real bytes for
// it, since this app only loads the 4 required character files, never any
// referenced `.act` file. See
// .vibe/decisions/010-palette-picker-scope-and-external-override-only.md.
import { setSectionHeader } from "../shell/section-header.ts";
import {
  type SpritePixelResult,
  type WasmBridgeOptions,
  resolveSpritePixels as defaultResolveSpritePixels,
} from "../wasm/bridge.ts";
import type { CharacterData, Sprite } from "../wasm/types.ts";
import { defaultDrawPixels } from "./sprite-browser.ts";
import { createViewportFit } from "./viewport-fit.ts";

export interface PalettePickerOptions {
  /** Called with the slot (counting from 1) of the palette variant picked for a 3D character's model. */
  onPaletteSlotChange?: (slot: number) => void;
  /** Called with the newly validated override bytes, or `null` on reset — the caller (`app`) forwards this to the sprite browser's and animation player's own `setPaletteOverride`. */
  onPaletteChange: (overridePaletteBytes: Uint8Array | null) => void;
  /** Every file of the folder the character was loaded from: the palette files the character names are looked up in it. Defaults to none (every named file then shows as missing). */
  folderFiles?: readonly GatheredFile[];
  /** Draws the preview sprite. Defaults to the real canvas 2D draw; injectable for testing. */
  drawPixels?: (
    canvas: HTMLCanvasElement,
    pixels: Uint8Array,
    width: number,
    height: number,
  ) => void;
  /** Reads the uploaded File's bytes. Defaults to the real FileReader-based read; injectable for testing. */
  readFileBytes?: (file: File) => Promise<Uint8Array>;
  /** Probe-resolves the uploaded bytes against a real sprite to validate them. Defaults to the real WASM bridge; injectable for testing. */
  resolveSpritePixels?: (
    sffBytes: Uint8Array,
    requests: readonly (readonly [number, number])[],
    overridePaletteBytes: Uint8Array | null,
    options?: WasmBridgeOptions,
  ) => Promise<SpritePixelResult[]>;
  /** Forwarded to the default resolveSpritePixels; ignored if resolveSpritePixels is overridden. */
  bridgeOptions?: WasmBridgeOptions;
}

/**
 * `renderPalettePicker` is only ever really invoked once per session, but
 * tests call it repeatedly — torn down at the top of every call, before a
 * fresh one is made, so a locale-change subscription from a previous call
 * never accumulates or fires against content no longer on the page. See
 * .vibe/decisions/019-i18n-integration-approach.md.
 */
let currentUnsubscribeLocaleChange: (() => void) | undefined;
/** Same "torn down at top of every call" shape, for the beginner-mode tooltip's own subscription (backlog item 022). */
let currentDestroyOverrideTooltip: (() => void) | undefined;
/** Same shape, for the preview viewport's size watcher. */
let currentDestroyPreviewFit: (() => void) | undefined;

function formatReferenced(character: CharacterData): string {
  const count = character.palettes.length;
  if (count === 0) {
    return t(
      "palettePicker.referencedNone",
      "This character references no external palette files.",
    );
  }
  const noun = t(
    count === 1
      ? "palettePicker.paletteFileSingular"
      : "palettePicker.paletteFilePlural",
    count === 1 ? "palette file" : "palette files",
  );
  return t(
    "palettePicker.referencedSome",
    "This character references {{count}} {{noun}} for player-color variants. Click one to preview it, or load another file below.",
    { count: String(count), noun },
  );
}

/** Why a palette file the character names cannot be applied from the folder. */
type TagProblem = "not-found" | "ambiguous";

interface ReferencedTag {
  button: HTMLElement;
  reason: HTMLElement | null;
  problem: TagProblem | null;
  file: File | null;
}

function reasonText(problem: TagProblem): string {
  if (problem === "ambiguous") {
    return t(
      "palettePicker.reasonAmbiguous",
      "several files with this name in the folder",
    );
  }
  return t("palettePicker.reasonNotFound", "not found in the selected folder");
}

/** The palette file standing for the character's own palette 0 in the preview: sprite (0, 0), else the first of the sheet. */
function findPreviewSprite(character: CharacterData): Sprite | null {
  const all = character.sprites.flatMap((group) => group.sprites);
  const standing = all.find(
    (sprite) => sprite.group === 0 && sprite.image === 0,
  );
  return standing ?? all[0] ?? null;
}

/** A palette's colour at `index`: an `.act` stores its 256 triplets in reverse index order (the first triplet is index 255), as the `sff` library decodes it. */
function actColor(bytes: Uint8Array, index: number): [number, number, number] {
  const offset = (255 - index) * 3;
  return [bytes[offset], bytes[offset + 1], bytes[offset + 2]];
}

function hex(value: number): string {
  return value.toString(16).padStart(2, "0");
}

/**
 * Renders the palette picker into `root`, replacing its previous content
 * (and any in-flight upload state) entirely. `character === null` or
 * `sffBytes === null` (nothing loaded yet) renders nothing, mirroring the
 * sprite browser's own convention.
 */
export function renderPalettePicker(
  root: HTMLElement,
  character: CharacterData | null,
  sffBytes: Uint8Array | null,
  options: PalettePickerOptions,
): void {
  currentUnsubscribeLocaleChange?.();
  currentUnsubscribeLocaleChange = undefined;
  currentDestroyOverrideTooltip?.();
  currentDestroyOverrideTooltip = undefined;
  currentDestroyPreviewFit?.();
  currentDestroyPreviewFit = undefined;
  root.replaceChildren();
  if (character === null || sffBytes === null) return;
  const sffBytesNonNull: Uint8Array = sffBytes;
  const characterNonNull: CharacterData = character;

  const readFileBytes = options.readFileBytes ?? readFileAsBytes;
  const resolvePixels =
    options.resolveSpritePixels ?? defaultResolveSpritePixels;

  // The first real sprite (if any) this character's own data offers, used
  // to probe-validate an uploaded override before accepting it — see the
  // ADR for why a probe-resolve, not a byte-length check.
  const probeSprite = characterNonNull.sprites[0]?.sprites[0] ?? null;

  const panel = document.createElement("div");
  panel.className = "palette-picker";

  const header = document.createElement("wuik-section-header");
  header.className = "palette-picker__header";
  // A 3D character with no sprite sheet has no sprite to colour: its
  // palettes are the model's variants, and nothing else is offered.
  const modelOnly =
    characterNonNull.model3d !== undefined &&
    characterNonNull.sprites.every((group) => group.sprites.length === 0);
  function headerSentence(): string {
    if (modelOnly) {
      return t(
        "palettePicker.descriptionModel",
        "Choose the palette variant the model is drawn in.",
      );
    }
    return t(
      "palettePicker.description",
      "Preview an external .act palette on every sprite and animation frame.",
    );
  }
  setSectionHeader(
    header,
    t("palettePicker.heading", "Palette"),
    headerSentence(),
  );
  // Beginner-mode tooltip (backlog item 022): explains what a palette
  // override is, in the header's help slot beside the heading.
  const overrideTooltip = createInfoTooltip(
    t(
      "palettePicker.tooltipOverrideText",
      "An external color table (.act file) you upload, applied to every sprite in place of the character's own colors.",
    ),
    t("palettePicker.tooltipOverrideLabel", "What is a palette override?"),
  );
  currentDestroyOverrideTooltip = overrideTooltip.destroy;
  overrideTooltip.element.slot = "help";
  header.appendChild(overrideTooltip.element);

  const referencedPanel = document.createElement("wuik-panel");
  referencedPanel.className = "palette-picker__referenced-panel";
  const referenced = document.createElement("p");
  referenced.className = "palette-picker__referenced";
  referenced.textContent = formatReferenced(characterNonNull);
  referencedPanel.appendChild(referenced);
  const folderFiles = options.folderFiles ?? [];
  const tags: ReferencedTag[] = [];
  if (characterNonNull.palettes.length > 0) {
    const list = document.createElement("ul");
    list.className = "palette-picker__referenced-names";
    for (const name of characterNonNull.palettes) {
      const resolution = resolveReferencedFile(name, folderFiles);
      const file =
        resolution.status === "success" ? resolution.entry.file : null;
      let problem: TagProblem | null = null;
      if (resolution.status === "ambiguous") problem = "ambiguous";
      if (resolution.status === "not-found") problem = "not-found";
      if (resolution.status === "no-reference") problem = "not-found";
      const item = document.createElement("li");
      item.className = "palette-picker__referenced-name";
      const button = document.createElement("wuik-button");
      button.setAttribute("variant", "secondary");
      button.textContent = name;
      item.appendChild(button);
      let reason: HTMLElement | null = null;
      if (problem !== null) {
        button.toggleAttribute("disabled", true);
        reason = document.createElement("span");
        reason.className = "palette-picker__reason";
        reason.textContent = reasonText(problem);
        item.appendChild(reason);
      }
      button.addEventListener("click", () => {
        if (file !== null) void handleUpload(file);
      });
      tags.push({ button, reason, problem, file });
      list.appendChild(item);
    }
    referencedPanel.appendChild(list);
  }

  // A 3D character's model has its own palettes: the `palN` material variants.
  const variantsPanel = document.createElement("wuik-panel");
  variantsPanel.className = "palette-picker__variants";
  const variantsStatus = document.createElement("p");
  variantsStatus.className = "palette-picker__variants-status";
  const variantButtons: { slot: number; button: HTMLElement }[] = [];
  let variantSlot = 1;
  function paintVariants(): void {
    for (const entry of variantButtons) {
      entry.button.toggleAttribute("pressed", entry.slot === variantSlot);
    }
    variantsStatus.textContent =
      variantButtons.length === 0
        ? t(
            "palettePicker.variantsNone",
            "The model has no palette variant: it is drawn with its own materials.",
          )
        : t("palettePicker.variantsInUse", "Model drawn in {{name}}.", {
            name: `pal${variantSlot}`,
          });
  }
  const model3d = characterNonNull.model3d;
  if (model3d !== undefined) {
    const list = document.createElement("ul");
    list.className = "palette-picker__referenced-names";
    for (const name of model3d.info.variants) {
      const match = /^pal(\d+)$/i.exec(name);
      if (match === null) continue;
      const slot = Number(match[1]);
      const item = document.createElement("li");
      const button = document.createElement("wuik-button");
      button.className = "palette-picker__variant";
      button.setAttribute("variant", "secondary");
      button.textContent = name;
      button.addEventListener("click", () => {
        variantSlot = slot;
        paintVariants();
        options.onPaletteSlotChange?.(slot);
      });
      item.appendChild(button);
      list.appendChild(item);
      variantButtons.push({ slot, button });
    }
    variantsPanel.append(variantsStatus, list);
    paintVariants();
  }

  const uploadButton = document.createElement("wuik-file-button");
  uploadButton.className = "palette-picker__upload-button";
  uploadButton.setAttribute("accept", ".act");
  uploadButton.setAttribute("variant", "primary");
  uploadButton.textContent = t(
    "palettePicker.uploadLabel",
    "Load palette override (.act)",
  );

  const status = document.createElement("p");
  status.className = "palette-picker__status";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  const resetButton = document.createElement("wuik-button");
  resetButton.setAttribute("variant", "secondary");
  resetButton.dataset.action = "reset-palette";
  resetButton.textContent = t(
    "palettePicker.resetButton",
    "Reset to character's own palette",
  );

  const actions = document.createElement("div");
  actions.className = "palette-picker__actions";
  actions.append(uploadButton, resetButton);

  // Live preview: the character's standing sprite, recoloured by whatever
  // palette is active, next to that palette's 256 colours.
  const previewSprite = findPreviewSprite(characterNonNull);
  const previewViewport = document.createElement("wuik-viewport");
  previewViewport.className = "palette-picker__preview";
  previewViewport.setAttribute(
    "label",
    t(
      "palettePicker.previewLabel",
      "Preview of the character with the active palette",
    ),
  );
  const previewCanvas = document.createElement("canvas");
  previewCanvas.className = "palette-picker__preview-canvas";
  previewCanvas.hidden = true;
  previewViewport.appendChild(previewCanvas);
  previewViewport.hidden = previewSprite === null;
  const previewFit = createViewportFit(previewViewport);
  currentDestroyPreviewFit = previewFit.destroy;

  const swatchesBox = document.createElement("div");
  swatchesBox.className = "palette-picker__colors";

  const controls = document.createElement("div");
  controls.className = "palette-picker__controls";
  controls.append(actions, status, swatchesBox);

  const overridePanel = document.createElement("wuik-panel");
  overridePanel.className = "palette-picker__override-panel";
  const workbench = document.createElement("div");
  workbench.className = "palette-picker__workbench";
  workbench.append(previewViewport, controls);
  overridePanel.appendChild(workbench);

  if (modelOnly) {
    panel.append(header, variantsPanel);
  } else if (model3d !== undefined) {
    panel.append(header, variantsPanel, referencedPanel, overridePanel);
  } else {
    panel.append(header, referencedPanel, overridePanel);
  }
  root.appendChild(panel);

  // The palette the character is drawn with before anyone picks another: the
  // one it starts with, and the one Reset goes back to.
  const defaultName = characterNonNull.defaultPalette ?? null;
  const defaultResolution =
    defaultName === null
      ? null
      : resolveReferencedFile(defaultName, folderFiles);
  const defaultFile =
    defaultResolution?.status === "success"
      ? defaultResolution.entry.file
      : null;
  let activeFileName: string | null = null;
  let activeBytes: Uint8Array | null = null;
  let requestToken = 0;
  let previewToken = 0;
  const drawPixels = options.drawPixels ?? defaultDrawPixels;
  // Whether `status` is currently showing one of this module's own
  // translatable texts ("idle" — using-own/active-override, computed from
  // `activeFileName` — or "checking") — retranslated on a locale change; a
  // raw WASM/bridge probe error is left untouched.
  let statusKind: "idle" | "checking" | "read-error" | "raw" = "idle";

  function refreshStatusAndReset(): void {
    statusKind = "idle";
    status.textContent = activeFileName
      ? t(
          "palettePicker.statusActiveOverride",
          "Palette in use: {{fileName}}.",
          {
            fileName: activeFileName,
          },
        )
      : t("palettePicker.statusUsingOwn", "Using each sprite's own palette.");
    resetButton.toggleAttribute(
      "disabled",
      activeFileName === (defaultFile?.name ?? null),
    );
    for (const tag of tags) {
      tag.button.toggleAttribute(
        "pressed",
        tag.file !== null && tag.file.name === activeFileName,
      );
    }
  }
  refreshStatusAndReset();

  /** The 256 colours of the active override, or a line saying sprites use their own palette. */
  function renderSwatches(): void {
    swatchesBox.replaceChildren();
    if (activeBytes === null) {
      const empty = document.createElement("p");
      empty.className = "palette-picker__swatches-empty";
      empty.textContent = t(
        "palettePicker.swatchesEmpty",
        "Each sprite uses its own palette. Load a palette file to see its 256 colours.",
      );
      swatchesBox.appendChild(empty);
      return;
    }
    const list = document.createElement("div");
    list.className = "palette-picker__swatches";
    list.setAttribute("role", "img");
    list.setAttribute(
      "aria-label",
      t("palettePicker.swatchesLabel", "The 256 colours of the active palette"),
    );
    for (let index = 0; index < 256; index++) {
      const [red, green, blue] = actColor(activeBytes, index);
      const swatch = document.createElement("span");
      swatch.className = "palette-picker__swatch";
      swatch.style.backgroundColor = `rgb(${red}, ${green}, ${blue})`;
      swatch.title = `${index}: #${hex(red)}${hex(green)}${hex(blue)}`;
      list.appendChild(swatch);
    }
    swatchesBox.appendChild(list);
  }
  renderSwatches();

  /** Draws the preview sprite with the active override (or its own colours); a newer call discards an older one still decoding. */
  async function refreshPreview(): Promise<void> {
    if (previewSprite === null) return;
    const token = ++previewToken;
    try {
      const [result] = await resolvePixels(
        sffBytesNonNull,
        [[previewSprite.group, previewSprite.image]],
        activeBytes,
        options.bridgeOptions,
      );
      if (token !== previewToken) return;
      if (!result.ok) {
        previewCanvas.hidden = true;
        return;
      }
      drawPixels(previewCanvas, result.pixels, result.width, result.height);
      previewCanvas.hidden = false;
      previewFit.fit();
    } catch {
      if (token === previewToken) previewCanvas.hidden = true;
    }
  }
  void refreshPreview();

  /** Makes `bytes` (from `fileName`) the active override everywhere on the page. */
  function applyOverride(
    fileName: string | null,
    bytes: Uint8Array | null,
  ): void {
    activeFileName = fileName;
    activeBytes = bytes;
    options.onPaletteChange(bytes);
    refreshStatusAndReset();
    renderSwatches();
    void refreshPreview();
  }

  async function handleUpload(file: File): Promise<void> {
    const token = ++requestToken;
    statusKind = "checking";
    status.textContent = t("palettePicker.statusChecking", "Checking…");

    let bytes: Uint8Array;
    try {
      bytes = await readFileBytes(file);
    } catch {
      if (token !== requestToken) return;
      statusKind = "read-error";
      status.textContent = t(
        "palettePicker.errorReadFile",
        "Could not read the selected file.",
      );
      return;
    }
    if (token !== requestToken) return; // superseded by a later upload

    if (probeSprite === null) {
      // Nothing to probe-validate against — accept optimistically, the
      // sprite browser/animation player will surface a decode error later
      // if it's actually malformed once something is shown with it.
      applyOverride(file.name, bytes);
      return;
    }

    const [result] = await resolvePixels(
      sffBytesNonNull,
      [[probeSprite.group, probeSprite.image]],
      bytes,
      options.bridgeOptions,
    );
    if (token !== requestToken) return; // superseded by a later upload

    if (!result.ok) {
      statusKind = "raw";
      status.textContent = result.error;
      return; // active override (if any) is left unchanged
    }

    applyOverride(file.name, bytes);
  }

  if (defaultFile !== null && !modelOnly) void handleUpload(defaultFile);

  // `wuik-files-selected` carries the accepted files (at most one here, the
  // button is not `multiple`), already checked against `accept`.
  uploadButton.addEventListener("wuik-files-selected", (event) => {
    const file = (event as CustomEvent<{ files: File[] }>).detail.files[0];
    if (!file) return;
    void handleUpload(file);
  });

  resetButton.addEventListener("click", () => {
    if (activeFileName === (defaultFile?.name ?? null)) return;
    requestToken++; // discard any in-flight upload's result
    if (defaultFile === null) {
      applyOverride(null, null);
      return;
    }
    void handleUpload(defaultFile);
  });

  // Live locale switching (backlog item 018): static labels always
  // retranslate; the status line only retranslates when it's currently
  // showing this module's own translatable text ("idle"/"checking"/
  // "read-error") — a raw WASM/bridge probe error is left untouched.
  currentUnsubscribeLocaleChange = onLocaleChange(() => {
    setSectionHeader(
      header,
      t("palettePicker.heading", "Palette"),
      headerSentence(),
    );
    referenced.textContent = formatReferenced(characterNonNull);
    previewViewport.setAttribute(
      "label",
      t(
        "palettePicker.previewLabel",
        "Preview of the character with the active palette",
      ),
    );
    for (const tag of tags) {
      if (tag.reason !== null && tag.problem !== null) {
        tag.reason.textContent = reasonText(tag.problem);
      }
    }
    renderSwatches();
    uploadButton.textContent = t(
      "palettePicker.uploadLabel",
      "Load palette override (.act)",
    );
    resetButton.textContent = t(
      "palettePicker.resetButton",
      "Reset to character's own palette",
    );
    overrideTooltip.setText(
      t(
        "palettePicker.tooltipOverrideText",
        "An external color table (.act file) you upload, applied to every sprite in place of the character's own colors.",
      ),
      t("palettePicker.tooltipOverrideLabel", "What is a palette override?"),
    );
    if (statusKind === "idle") {
      refreshStatusAndReset();
    } else if (statusKind === "checking") {
      status.textContent = t("palettePicker.statusChecking", "Checking…");
    } else if (statusKind === "read-error") {
      status.textContent = t(
        "palettePicker.errorReadFile",
        "Could not read the selected file.",
      );
    }
  });
}
