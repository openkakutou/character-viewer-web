// What a creator who checks a character is told it lacks, read from the data
// the library gives. Nothing here evaluates code: a state a script chooses by
// an expression is not named, an animation a state picks by an expression is
// not followed.
//
// The lists of what is required are the engine's own common states'
// (`character`'s docs/3d-character-extension.md section 6, read from Ikemen
// GO's `common1.cns.zss`), cut down to what is not in doubt: an animation is
// "required" here when Kung Fu Man, the engine's own sample, has it and it is
// missing from no more than a sixth of the twenty characters of the collection
// the viewer was checked on (`.vibe/decisions/033`), so that a good character
// is rarely told it lacks one.
import { statesByAnimation } from "../viewer/animation-states.ts";
import type { CharacterData } from "../wasm/types.ts";

/** The animations the engine's common states play, that a character is told it lacks. */
export const REQUIRED_ANIMATIONS: readonly number[] = [
  0, 10, 11, 12, 20, 21, 40, 41, 42, 43, 47, 100, 105, 120, 130, 131, 132, 140,
  150, 151, 152, 5000, 5001, 5002, 5010, 5011, 5012, 5020, 5021, 5022, 5030,
  5040, 5050, 5051, 5070, 5080, 5090, 5100, 5110, 5120, 5160, 5170, 5200, 5210,
  5300,
];

/** The sprites the select screen reads: the small and the large portrait. */
export const REQUIRED_SPRITES: readonly [number, number][] = [
  [9000, 0],
  [9000, 1],
];

/** A state number the engine's own common states define when the `.def` does not give them (`stcommon`). */
function isCommonState(number: number): boolean {
  return number < 200 || number >= 5000;
}

export type Finding =
  | { kind: "missing-animation"; number: number; playedBy: number[] }
  | { kind: "state-without-animation"; state: number; animation: number }
  | { kind: "missing-sprite"; group: number; image: number }
  | {
      kind: "frames-without-sprite";
      animation: number;
      sprites: [number, number][];
    }
  | { kind: "unused-sprite"; group: number; image: number }
  | { kind: "missing-state"; state: number; from: number[] };

/** Problems are what a creator is told to fix; notes are said once and kept out of the way (most characters have many). */
export function isNote(finding: Finding): boolean {
  return finding.kind === "unused-sprite";
}

export interface Checked {
  findings: Finding[];
  /** What was looked at, to say when nothing is wrong. */
  counts: { animations: number; sprites: number; states: number };
}

const LITERAL_NUMBER = /^-?\d+$/;

export function checkCharacter(character: CharacterData): Checked {
  const findings: Finding[] = [];
  const animationNumbers = new Set(character.animations.map((a) => a.number));
  const hasSheet = character.sprites.some((group) => group.sprites.length > 0);
  const spriteKeys = new Set<string>();
  for (const group of character.sprites) {
    for (const sprite of group.sprites) {
      spriteKeys.add(`${sprite.group},${sprite.image}`);
    }
  }
  const playedBy = statesByAnimation(character.stateDefs);

  // Animations the engine's common states play, that the character lacks.
  for (const number of REQUIRED_ANIMATIONS) {
    if (animationNumbers.has(number)) continue;
    findings.push({
      kind: "missing-animation",
      number,
      playedBy: playedBy.get(number) ?? [],
    });
  }

  // A state that plays an animation the .air does not define.
  for (const stateDef of character.stateDefs) {
    if (stateDef.headerExprs.anim !== undefined) continue;
    if (stateDef.anim <= 0 && stateDef.number < 0) continue;
    if (stateDef.anim < 0) continue;
    if (animationNumbers.has(stateDef.anim)) continue;
    // The common animations are already told as required.
    if (REQUIRED_ANIMATIONS.includes(stateDef.anim)) continue;
    if (isCommonState(stateDef.number) && stateDef.number >= 5000) continue;
    findings.push({
      kind: "state-without-animation",
      state: stateDef.number,
      animation: stateDef.anim,
    });
  }

  if (hasSheet) {
    for (const [group, image] of REQUIRED_SPRITES) {
      if (!spriteKeys.has(`${group},${image}`)) {
        findings.push({ kind: "missing-sprite", group, image });
      }
    }
    // A frame that names a sprite the sheet lacks (the stage says "sprite not found" for it).
    for (const animation of character.animations) {
      const lacking = new Map<string, [number, number]>();
      for (const frame of animation.frames) {
        if (frame.group < 0 || frame.image < 0 || frame.pose !== undefined) {
          continue;
        }
        const key = `${frame.group},${frame.image}`;
        if (!spriteKeys.has(key)) lacking.set(key, [frame.group, frame.image]);
      }
      if (lacking.size > 0) {
        findings.push({
          kind: "frames-without-sprite",
          animation: animation.number,
          sprites: [...lacking.values()],
        });
      }
    }
    // Sprites no frame uses (the portraits and group 0 are read by the engine, not by an animation).
    const used = new Set<string>();
    for (const animation of character.animations) {
      for (const frame of animation.frames) {
        used.add(`${frame.group},${frame.image}`);
      }
    }
    for (const group of character.sprites) {
      for (const sprite of group.sprites) {
        if (sprite.group === 0 || sprite.group >= 9000) continue;
        if (!used.has(`${sprite.group},${sprite.image}`)) {
          findings.push({
            kind: "unused-sprite",
            group: sprite.group,
            image: sprite.image,
          });
        }
      }
    }
  }

  // A ChangeState to a state no file defines.
  const defined = new Set(character.stateDefs.map((s) => s.number));
  const stcommonRead = (character.stateFileReports ?? []).some(
    (report) => report.key === "stcommon" && report.status === "read",
  );
  const named = new Map<number, Set<number>>();
  for (const stateDef of character.stateDefs) {
    for (const controller of stateDef.controllers) {
      if (controller.type.toLowerCase() !== "changestate") continue;
      const value = (controller.parameters.value ?? "").trim();
      if (!LITERAL_NUMBER.test(value)) continue;
      const target = Number(value);
      if (defined.has(target)) continue;
      if (!stcommonRead && isCommonState(target)) continue;
      const from = named.get(target) ?? new Set<number>();
      from.add(stateDef.number);
      named.set(target, from);
    }
  }
  for (const [state, from] of named) {
    findings.push({
      kind: "missing-state",
      state,
      from: [...from].sort((a, b) => a - b),
    });
  }

  return {
    findings,
    counts: {
      animations: character.animations.length,
      sprites: spriteKeys.size,
      states: character.stateDefs.length,
    },
  };
}
