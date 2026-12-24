// Typed mirror of the JSON contract published by the `character` WASM
// module (`OpenKakutouCharacter.load`). Field names and shapes match the
// Go-side `json:"..."` tags exactly — see `character`'s
// .vibe/decisions/019-wasm-entrypoint-byte-buffer-loading-and-json-contract.md.
// These are pure data types: no parsing/decoding logic lives here.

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
  triggers: string[];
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
}

/** The full character graph returned by `OpenKakutouCharacter.load`. */
export interface CharacterData {
  name: string;
  /** The character's author/creator, from the `.def` `[Info]` section's "author" key. Empty when the source `.def` doesn't set it. */
  author: string;
  animations: Animation[];
  sprites: SpriteGroup[];
  stateDefs: StateDef[];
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
