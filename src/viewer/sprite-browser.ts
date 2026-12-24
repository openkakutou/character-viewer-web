import { onLocaleChange, t } from "../i18n/i18n.ts";
import { createInfoTooltip } from "../preferences/info-tooltip.ts";
// The sprite browser (backlog item 005): browse every sprite group/image of
// a loaded character and see its actual decoded pixels. Sprite pixel data
// is never part of `CharacterData` (metadata only — see wasm/types.ts), so
// decoding happens on demand, one sprite at a time, via the WASM bridge's
// separate resolveSpritePixels call and the raw `.sff` bytes threaded
// through from the file input (.vibe/decisions/006). The preview canvas is
// wrapped in web-ui-kit's `<wuik-viewport>` for zoom/pan/reset-to-fit
// (backlog item 016, .vibe/decisions/018) — that control was not
// installable when this screen first shipped, so it used a local
// scale-to-fit instead (.vibe/decisions/007, now superseded). The animation
// player and the two game-mode stages use the same viewport.
import { setSectionHeader } from "../shell/section-header.ts";
import {
  type SpritePixelResult,
  type WasmBridgeOptions,
  resolveSpritePixels as defaultResolveSpritePixels,
} from "../wasm/bridge.ts";
import type { CharacterData, Sprite, SpriteGroup } from "../wasm/types.ts";
import { createViewportFit } from "./viewport-fit.ts";

/**
 * Draws `pixels` (a flat, row-major RGBA buffer, straight alpha) onto
 * `canvas` at their native resolution. The real, browser-only
 * implementation — tests inject a stub instead, since jsdom does not
 * implement `HTMLCanvasElement.getContext("2d")` at all. Exported so other
 * preview panels (e.g. the animation player, item 007) can reuse the same
 * default instead of duplicating it.
 */
export function defaultDrawPixels(
  canvas: HTMLCanvasElement,
  pixels: Uint8Array,
  width: number,
  height: number,
): void {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.putImageData(
    new ImageData(new Uint8ClampedArray(pixels), width, height),
    0,
    0,
  );
}

export interface SpriteBrowserOptions {
  /** Decodes sprite pixels. Defaults to the real WASM bridge; injectable for testing. */
  resolveSpritePixels?: (
    sffBytes: Uint8Array,
    requests: readonly (readonly [number, number])[],
    overridePaletteBytes: Uint8Array | null,
    options?: WasmBridgeOptions,
  ) => Promise<SpritePixelResult[]>;
  /** Forwarded to the default resolveSpritePixels; ignored if resolveSpritePixels is overridden. */
  bridgeOptions?: WasmBridgeOptions;
  /** Draws decoded pixels onto the preview canvas. Defaults to the real canvas 2D draw; injectable for testing. */
  drawPixels?: (
    canvas: HTMLCanvasElement,
    pixels: Uint8Array,
    width: number,
    height: number,
  ) => void;
}

/** Returned by `renderSpriteBrowser` so a caller (the palette picker) can push a new palette override without a full re-render, preserving the current selection/expanded groups. */
export interface SpriteBrowserHandle {
  /** Re-resolves the currently selected sprite (if any) with `overridePaletteBytes`, and applies it to every future selection until changed again. */
  setPaletteOverride(overridePaletteBytes: Uint8Array | null): void;
  /** Whether the sheet holds this sprite. */
  hasSprite(group: number, image: number): boolean;
  /** Opens a sprite's group, chooses it and puts it in sight; false if the sheet has none. */
  showSprite(group: number, image: number): boolean;
}

const noopHandle: SpriteBrowserHandle = {
  setPaletteOverride() {},
  hasSprite: () => false,
  showSprite: () => false,
};

/**
 * `renderSpriteBrowser` is only ever really invoked once per session, but
 * tests call it repeatedly — torn down at the top of every call, before a
 * fresh one is made, so a locale-change subscription from a previous call
 * never accumulates or fires against content no longer on the page. See
 * .vibe/decisions/019-i18n-integration-approach.md.
 */
let currentUnsubscribeLocaleChange: (() => void) | undefined;
/** Same "torn down at top of every call" shape, for the beginner-mode tooltip's own subscription (backlog item 022). */
let currentDestroyGroupTooltip: (() => void) | undefined;
/** Same shape, for the preview viewport's size watcher. */
let currentDestroyViewportFit: (() => void) | undefined;

/**
 * Renders the sprite browser into `root`, replacing its previous content
 * (and any in-flight selection state) entirely. `character === null` or
 * `sffBytes === null` (nothing loaded yet) renders nothing, mirroring the
 * characteristics panel's convention.
 */
export function renderSpriteBrowser(
  root: HTMLElement,
  character: CharacterData | null,
  sffBytes: Uint8Array | null,
  options: SpriteBrowserOptions = {},
): SpriteBrowserHandle {
  currentUnsubscribeLocaleChange?.();
  currentUnsubscribeLocaleChange = undefined;
  currentDestroyGroupTooltip?.();
  currentDestroyGroupTooltip = undefined;
  currentDestroyViewportFit?.();
  currentDestroyViewportFit = undefined;
  root.replaceChildren();
  if (character === null || sffBytes === null) return noopHandle;
  // Narrowed into a fresh binding: TS does not carry a parameter's narrowed
  // type into a nested closure (selectSprite, below) since it can't prove
  // the parameter isn't reassigned before the closure runs.
  const sffBytesNonNull: Uint8Array = sffBytes;

  const resolvePixels =
    options.resolveSpritePixels ?? defaultResolveSpritePixels;
  const drawPixels = options.drawPixels ?? defaultDrawPixels;

  const totalSpriteCount = character.sprites.reduce(
    (sum, group) => sum + group.sprites.length,
    0,
  );

  const panel = document.createElement("div");
  panel.className = "sprite-browser";

  const header = document.createElement("wuik-section-header");
  header.className = "sprite-browser__header";
  setSectionHeader(
    header,
    t("spriteBrowser.heading", "Sprites ({{count}})", {
      count: String(totalSpriteCount),
    }),
    t(
      "spriteBrowser.description",
      "Browse every sprite of the .sff sheet, one group at a time.",
    ),
  );
  panel.appendChild(header);

  // Beginner-mode tooltip (backlog item 022): exactly one icon explaining
  // "group", in the header's help slot beside the heading, not one repeated
  // on every group row below. See
  // .vibe/decisions/022-beginner-mode-tooltip-widget-and-placement.md.
  const groupTooltip = createInfoTooltip(
    t(
      "spriteBrowser.tooltipGroupText",
      "Sprites sharing the same group index in the .sff sheet.",
    ),
    t("spriteBrowser.tooltipGroupLabel", "What is a sprite group?"),
  );
  currentDestroyGroupTooltip = groupTooltip.destroy;
  groupTooltip.element.slot = "help";
  header.appendChild(groupTooltip.element);

  // A 3D character's body is its model: say so, and what the sheet is then.
  const modelNote = document.createElement("wuik-empty-state");
  modelNote.className = "sprite-browser__model-note";
  function modelNoteText(): string {
    const model = character?.model ?? "";
    if (character?.model3dError !== undefined) return character.model3dError;
    const info = character?.model3d?.info;
    if (totalSpriteCount > 0) {
      return t(
        "spriteBrowser.modelNoteEffects",
        "The body of this character is the 3D model {{model}}: these sprites are the effects drawn beside it.",
        { model },
      );
    }
    return t(
      "spriteBrowser.modelNote",
      "The body of this character is the 3D model {{model}} ({{clips}} animation clips, {{variants}} palette variants). Its Animation section plays the model.",
      {
        model,
        clips: String(info?.clips.length ?? 0),
        variants: String(info?.variants.length ?? 0),
      },
    );
  }
  function paintModelNote(): void {
    modelNote.setAttribute(
      "heading",
      t("spriteBrowser.modelNoteHeading", "No sprite sheet"),
    );
    if (totalSpriteCount > 0) modelNote.removeAttribute("heading");
    modelNote.textContent = modelNoteText();
  }
  const hasModel = (character.model ?? "") !== "";
  if (hasModel) {
    paintModelNote();
    panel.appendChild(modelNote);
  }

  if (totalSpriteCount === 0 && hasModel) {
    root.appendChild(panel);
    currentUnsubscribeLocaleChange = onLocaleChange(() => {
      setSectionHeader(
        header,
        t("spriteBrowser.heading", "Sprites ({{count}})", { count: "0" }),
        t(
          "spriteBrowser.description",
          "Browse every sprite of the .sff sheet, one group at a time.",
        ),
      );
      paintModelNote();
    });
    return noopHandle;
  }

  if (totalSpriteCount === 0) {
    const empty = document.createElement("wuik-empty-state");
    empty.className = "sprite-browser__empty";
    empty.setAttribute("heading", t("spriteBrowser.emptyHeading", "No sprite"));
    empty.textContent = t("spriteBrowser.empty", "No sprites found.");
    panel.appendChild(empty);
    root.appendChild(panel);
    return noopHandle;
  }

  const body = document.createElement("div");
  body.className = "sprite-browser__body";

  const list = document.createElement("div");
  list.className = "sprite-browser__list";

  const preview = document.createElement("wuik-panel");
  preview.className = "sprite-browser__preview";

  const viewport = document.createElement("wuik-viewport");
  viewport.className = "sprite-browser__viewport";
  const canvas = document.createElement("canvas");
  canvas.className = "sprite-browser__canvas";
  canvas.hidden = true;
  viewport.appendChild(canvas);
  const viewportFit = createViewportFit(viewport);
  currentDestroyViewportFit = viewportFit.destroy;

  const status = document.createElement("p");
  status.className = "sprite-browser__preview-status";
  status.setAttribute("role", "status");
  status.textContent = t(
    "spriteBrowser.selectHint",
    "Select a sprite to preview it.",
  );

  preview.append(viewport, status);

  // Guards against a slower, superseded decode overwriting a newer
  // selection's preview: only the response matching the *current* token is
  // ever applied.
  let selectionToken = 0;
  let selectedRow: HTMLElement | null = null;
  // The palette picker's active override, if any — applied to every
  // resolve from here on. Re-resolving the last selection (rather than a
  // full re-render) is how `setPaletteOverride` reflects a palette change
  // without losing which group is expanded or which sprite is selected.
  let activeOverride: Uint8Array | null = null;
  let lastSelected: { sprite: Sprite; row: HTMLElement } | null = null;
  // Whether `status` is currently showing this module's own translatable
  // "Loading…" text — retranslated on a locale change; an error (raw, from
  // the WASM bridge) or the empty "shown" state is left untouched.
  let previewStatusKind: "idle" | "loading" | "error" | "shown" = "idle";

  function selectSprite(sprite: Sprite, row: HTMLElement): void {
    selectedRow?.removeAttribute("selected");
    selectedRow = row;
    row.setAttribute("selected", "");
    lastSelected = { sprite, row };

    const token = ++selectionToken;
    canvas.hidden = true;
    previewStatusKind = "loading";
    status.textContent = t("spriteBrowser.loading", "Loading…");
    status.classList.remove("sprite-browser__preview-status--error");

    resolvePixels(
      sffBytesNonNull,
      [[sprite.group, sprite.image]],
      activeOverride,
      options.bridgeOptions,
    ).then(([result]) => {
      if (token !== selectionToken) return; // superseded by a later selection

      if (!result.ok) {
        canvas.hidden = true;
        previewStatusKind = "error";
        status.textContent = result.error;
        status.classList.add("sprite-browser__preview-status--error");
        return;
      }

      drawPixels(canvas, result.pixels, result.width, result.height);
      canvas.hidden = false;
      previewStatusKind = "shown";
      status.textContent = "";
      viewportFit.fit();
    });
  }

  /** What opens a group, by the group's index: set where each group is made. */
  const expanders = new Map<number, () => void>();
  const rowsBySprite = new Map<string, HTMLElement>();

  const sheet = character.sprites;

  function findSprite(
    group: number,
    image: number,
  ): { sprite: Sprite; groupIndex: number } | undefined {
    for (const sheetGroup of sheet) {
      const sprite = sheetGroup.sprites.find(
        (candidate) => candidate.group === group && candidate.image === image,
      );
      if (sprite !== undefined) {
        return { sprite, groupIndex: sheetGroup.index };
      }
    }
    return undefined;
  }

  const groupToggles: Array<{
    toggle: HTMLElement;
    index: number;
    count: number;
  }> = [];

  for (const group of character.sprites) {
    const groupEl = document.createElement("div");
    groupEl.className = "sprite-browser__group";

    const toggle = document.createElement("wuik-list-row");
    toggle.className = "sprite-browser__group-toggle";
    toggle.setAttribute("expandable", "");
    toggle.textContent = t(
      "spriteBrowser.groupToggle",
      "Group {{index}} ({{count}})",
      { index: String(group.index), count: String(group.sprites.length) },
    );
    groupToggles.push({
      toggle,
      index: group.index,
      count: group.sprites.length,
    });

    const spriteList = document.createElement("div");
    spriteList.className = "sprite-browser__sprites";
    spriteList.hidden = true;

    let mounted = false;
    function setExpanded(expanded: boolean): void {
      spriteList.hidden = !expanded;
      if (expanded && !mounted) {
        mounted = true;
        const rows = mountSprites(group, spriteList, selectSprite);
        group.sprites.forEach((sprite, index) => {
          const row = rows[index];
          if (row !== undefined) {
            rowsBySprite.set(`${sprite.group},${sprite.image}`, row);
          }
        });
      }
    }
    toggle.addEventListener("wuik-toggle", (event) => {
      setExpanded(
        (event as CustomEvent<{ expanded: boolean }>).detail.expanded,
      );
    });
    expanders.set(group.index, () => {
      toggle.setAttribute("expanded", "");
      setExpanded(true);
    });

    groupEl.append(toggle, spriteList);
    list.appendChild(groupEl);
  }

  body.append(list, preview);
  panel.appendChild(body);
  root.appendChild(panel);

  // Live locale switching (backlog item 018): the heading, every group
  // toggle's label, and the preview status (only while it's showing this
  // module's own translatable "Loading…" text) retranslate in place —
  // expanded/selected state and an in-flight decode are untouched.
  currentUnsubscribeLocaleChange = onLocaleChange(() => {
    if (hasModel) paintModelNote();
    setSectionHeader(
      header,
      t("spriteBrowser.heading", "Sprites ({{count}})", {
        count: String(totalSpriteCount),
      }),
      t(
        "spriteBrowser.description",
        "Browse every sprite of the .sff sheet, one group at a time.",
      ),
    );
    groupTooltip.setText(
      t(
        "spriteBrowser.tooltipGroupText",
        "Sprites sharing the same group index in the .sff sheet.",
      ),
      t("spriteBrowser.tooltipGroupLabel", "What is a sprite group?"),
    );
    for (const entry of groupToggles) {
      entry.toggle.textContent = t(
        "spriteBrowser.groupToggle",
        "Group {{index}} ({{count}})",
        { index: String(entry.index), count: String(entry.count) },
      );
    }
    if (previewStatusKind === "idle") {
      status.textContent = t(
        "spriteBrowser.selectHint",
        "Select a sprite to preview it.",
      );
    }
    if (previewStatusKind === "loading") {
      status.textContent = t("spriteBrowser.loading", "Loading…");
    }
  });

  return {
    setPaletteOverride(overridePaletteBytes) {
      activeOverride = overridePaletteBytes;
      if (lastSelected) selectSprite(lastSelected.sprite, lastSelected.row);
    },
    hasSprite(group, image) {
      return findSprite(group, image) !== undefined;
    },
    showSprite(group, image) {
      const sprite = findSprite(group, image);
      if (sprite === undefined) return false;
      expanders.get(sprite.groupIndex)?.();
      const row = rowsBySprite.get(`${group},${image}`);
      if (row === undefined) return false;
      selectSprite(sprite.sprite, row);
      row.scrollIntoView?.({ block: "nearest" });
      row.focus();
      return true;
    },
  };
}

function mountSprites(
  group: SpriteGroup,
  container: HTMLElement,
  onSelect: (sprite: Sprite, row: HTMLElement) => void,
): HTMLElement[] {
  const rows: HTMLElement[] = [];
  for (const sprite of group.sprites) {
    const row = document.createElement("wuik-list-row");
    row.className = "sprite-browser__sprite";
    row.textContent = `${sprite.group}, ${sprite.image} — ${sprite.width}×${sprite.height}`;
    row.addEventListener("click", () => onSelect(sprite, row));
    container.appendChild(row);
    rows.push(row);
  }
  return rows;
}
