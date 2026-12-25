// Typed mirror of the JSON contract published by the `character` WASM
// module (`OpenKakutouCharacter.load`). Field names and shapes match the
// Go-side `json:"..."` tags exactly — see `character`'s
// .vibe/decisions/019-wasm-entrypoint-byte-buffer-loading-and-json-contract.md.
// These are pure data types: no parsing/decoding logic lives here.
import type { GlbInfo } from "../model3d/glb-info.ts";

/** A frame's mirroring axis, matching the tokens used in `.air` files. */
export type Flip = "" | "H" | "V" | "HV";

/**
 * A frame's blending mode token as found in `.air` files (e.g. "A" for
 * additive, "S" for subtractive). Empty string means normal blending.
 */
export type BlendMode = string;

/** A `.cns` [Statedef N] block's "type" parameter. */
export type StateType = "S" | "C" | "A" | "L" | "U";

/** A `.cns` [Statedef N] block's "movetype" parameter. */
export type MoveType = "A" | "I" | "H" | "U";

/** A `.cns` [Statedef N] block's "physics" parameter. */
export type PhysicsType = "S" | "C" | "A" | "N" | "U";

/** An axis-aligned collision box (Clsn1/Clsn2 coordinate system). */
export interface ClsnBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A single displayed image within an Animation. */
export interface Frame {
  group: number;
  image: number;
  x: number;
  y: number;
  time: number;
  flip: Flip;
  blend: BlendMode;
  clsn1: ClsnBox[];
  clsn2: ClsnBox[];
  /** Set on an OpenKakutou 3D frame (`Pose3D:`): the glTF clip and the tick of the pose. `group` and `image` are then -1. */
  pose?: { clip: string; tick: number };
}

/** One `.air` `[Begin Action N]` block. */
export interface Animation {
  number: number;
  frames: Frame[];
  loopStart: number;
}

/** One sprite within a `.sff` sprite group. */
export interface Sprite {
  group: number;
  image: number;
  width: number;
  height: number;
  axisX: number;
  axisY: number;
  palette: number;
}

/** A group of sprites sharing the same `.sff` group index. */
export interface SpriteGroup {
  index: number;
  sprites: Sprite[];
}

/** A `.cns` state controller, stored as unevaluated trigger/parameter data. */
export interface Controller {
  type: string;
  /** Every trigger line, all groups joined: the conditions one after the other, whatever they are to each other. */
  triggers: string[];
  /** A `.cns` controller's `triggerall` lines (all must hold); absent on a controller made from a `.zss` script. */
  triggerAll?: string[];
  /** A `.cns` controller's `trigger1`, `trigger2`... groups: the controller runs when every line of one group holds. Absent on a controller made from a `.zss` script, whose `triggers` are the conditions all around it. */
  triggerGroups?: string[][];
  parameters: Record<string, string>;
}

/** One `.cmd` `[Command]` section: a named input a player can perform. */
export interface Command {
  name: string;
  /** The input as written in the file, such as `~D, DF, F, x`. */
  input: string;
  /** This command's own time window in ticks; 0 when it sets none, the file's default then applies. */
  time: number;
  /** This command's own buffer in ticks; 0 when it sets none. */
  bufferTime: number;
}

/** A character's parsed `.cmd` file (the `character` library's `cmd.CommandFile`). Empty when it has none. */
export interface CommandFile {
  remap: Record<string, string>;
  /** The file's `[Defaults]`; 0 where it sets none. */
  defaults: { time: number; bufferTime: number };
  commands: Command[];
  /** The `[Statedef -1]` of the file and its controllers, which turn a recognised command into a state change. */
  states: StateDef[];
}

/** One `.cns` `[Statedef N]` block plus its controllers. */
export interface StateDef {
  number: number;
  type: StateType;
  moveType: MoveType;
  physics: PhysicsType;
  anim: number;
  ctrl: boolean;
  powerAdd: number;
  juggle: number;
  faceP2: boolean;
  hitDefPersist: boolean;
  moveHitPersist: boolean;
  hitCountPersist: boolean;
  sprPriority: number;
  /**
   * Raw source text of a numeric or boolean header field (currently only
   * "anim" matters to this app) that held an unevaluated MUGEN/Ikemen
   * trigger expression instead of a literal value, keyed by lowercase
   * field name — e.g. `{ anim: "IfElse(Life < 500, 200, 201)" }`. A field
   * with no entry here parsed as a plain literal, so its own typed field
   * (`anim`, `ctrl`, etc.) holds the real value. Always an object (never
   * `null`), even when empty. See the game-mode Special Moves list (item
   * 009), which cannot evaluate an expression here and treats it the same
   * as "no clearly associated animation".
   */
  headerExprs: Record<string, string>;
  controllers: Controller[];
  /** How many controllers the state has; `controllers` is empty until `loadControllers` has read them. */
  controllerCount?: number;
}

/** One top-level block of a `.zss` script, as the library gives it (`zss.Block`). Only Statedef blocks matter here. */
export interface ZssBlock {
  kind: "Statedef" | "Function";
  /** The state number of a Statedef with a plain integer, else 0. */
  number: number;
  /** The number token when it is symbolic or relative (`const(StateDizzy)`, `+1`). */
  numberRaw?: string;
  /** The `;`-separated `key: value` fields of a Statedef header, keys in lower case, values as written. */
  headerParams: Record<string, string>;
  /** The script text of the block, unevaluated. */
  body: string;
}

/** One file's definition of a state: a `.cns` (or `.cmd`) state or a `.zss` Statedef block. */
export interface StatePart {
  file: string;
  cns?: StateDef;
  zss?: ZssBlock;
}

/** A state of the merged states the library gives: one part per defining file. */
export interface MergedState {
  number: number;
  parts: StatePart[];
}

/**
 * What became of one state file entry of the `.def` (`st`, `stN`, `stcommon`),
 * built by this app when it gathers the files, then completed with what the
 * library says of each (see `input/state-files.ts`). A file the folder does
 * not hold (such as `common1.cns`, which Ikemen GO takes from its own
 * `data/` folder) is `not-in-folder`: said, not an error.
 */
export interface StateFileReport {
  key: string;
  /** The entry as written in the `.def`. */
  path: string;
  status: "read" | "not-in-folder" | "ambiguous" | "unreadable" | "error";
  /** The name of the file read, for `read`. */
  file?: string;
  /** The files sharing the name, for `ambiguous`. */
  candidates?: string[];
  /** Why, for `unreadable` and `error`. */
  message?: string;
}

/** The full character graph returned by `OpenKakutouCharacter.load`. */
export interface CharacterData {
  name: string;
  /** The character's author/creator, from the `.def` `[Info]` section's "author" key. Empty when the source `.def` doesn't set it. */
  author: string;
  animations: Animation[];
  sprites: SpriteGroup[];
  /**
   * Every state the character defines: those of the `cns` entry, merged with
   * those of every state file read (`states`, see `wasm/merge-states.ts`).
   */
  stateDefs: StateDef[];
  /** The states of the state files given to the load, one entry per state number (the library's `states`). */
  states?: MergedState[];
  /** State files the library could not parse (its `stateErrors`). */
  stateErrors?: { file: string; error: string }[];
  /** The `.zss` scripts the library read, each with its own error when it could not parse it. */
  scripts?: { file: string; error?: string }[];
  /** One entry per state file of the `.def`, set by the folder loader; absent on a character loaded some other way. */
  stateFileReports?: StateFileReport[];
  /** The `.def` `model` key (the glTF binary of a 3D character), empty for a sprite character. */
  model?: string;
  /** Set by the folder input for a 3D character: the model's bytes and what its JSON declares (clips, palette variants, placement). */
  model3d?: { bytes: Uint8Array; info: GlbInfo };
  /** Set by the folder input when a 3D character's model cannot be shown: why. */
  model3dError?: string;
  /** Set by the folder input: the palette file (as the `.def` writes it) the character is drawn with before another is picked, `null` when the `.def` names none. */
  defaultPalette?: string | null;
  /** File paths referenced by the `.def`'s `[Files]` section for player-color variants (e.g. "kfm1.act") — metadata only, this app never has their bytes since it only loads the 4 required files. See the palette picker (item 006). */
  palettes: string[];
  /** Path to this character's sprite sheet (`.sff`) file, as referenced in the `.def` `[Files]` section ("sprite") — metadata only, exactly as written there. */
  spriteFile: string;
  /** Path to this character's animation (`.air`) file, as referenced in the `.def` `[Files]` section ("anim") — metadata only. */
  animationFile: string;
  /** Path to this character's sound (`.snd`) file, as referenced in the `.def` `[Files]` section ("sound") — metadata only. */
  soundFile: string;
  /** Path to this character's command input (`.cmd`) file, as referenced in the `.def` `[Files]` section ("cmd") — metadata only. */
  commandFile: string;
  /** The `.cmd` file's commands; empty when the character has none or it could not be read (`commandError`). */
  commands: CommandFile;
  /** Why the `.cmd` file given to the load could not be parsed; absent otherwise. */
  commandError?: string;
  /** Path to this character's main combat logic (`.cns`) file, as referenced in the `.def` `[Files]` section ("cns") — metadata only. */
  constantsFile: string;
  /** Additional state definition (`.st`) file paths beyond `constantsFile`, as referenced in the `.def` `[Files]` section ("st", "st1", "st2", ...), in file order — metadata only. */
  stateFiles: string[];
}

/**
 * Result of the typed bridge wrapper: exactly one of `character`/`error` is
 * ever meaningful, mirroring the WASM module's own `{character, error}`
 * contract one level up in TypeScript, as a discriminated union instead of
 * a thrown exception.
 */
export type CharacterResult =
  | { ok: true; character: CharacterData }
  | { ok: false; error: string };
