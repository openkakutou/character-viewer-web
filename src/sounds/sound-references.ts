// Who plays a sound: the states whose `PlaySnd` names it. Only a `value` that
// is two plain numbers is read (`5, 0`; the prefix `S` or none for the
// character's own `.snd`, `F` for the engine's common fight sounds, as Ikemen
// GO reads it: compiler.go `paramPrefixValue` and `getDataPrefix`, ref
// 54d4148a; a `.zss` writes it the same way, `playSnd{value: s7000,46}`). An
// expression is not evaluated, so it names no sound.
import type { StateDef } from "../wasm/types.ts";

export interface SoundRef {
  group: number;
  sample: number;
  /** `own`: the character's `.snd`. `common`: another sound set, which this `.snd` does not hold. */
  source: "own" | "common";
}

export interface SoundReferences {
  /** The sounds each state plays, in the order its controllers name them. */
  byState: Map<number, SoundRef[]>;
  /** The states that play each sound of the character's own `.snd`, by `soundKey`, in number order. */
  playedBy: Map<string, number[]>;
}

export function soundKey(group: number, sample: number): string {
  return `${group},${sample}`;
}

const PLAYSND_VALUE = /^([A-Za-z]*)\s*(-?\d+)\s*,\s*(-?\d+)$/;

/**
 * The sound a `PlaySnd` `value` names, or `null` when it is not two plain
 * numbers. `unprefixed` is whose sound a value with no `S` or `F` is: the
 * character's for a `PlaySnd`, the engine's for a HitDef's `hitsound` and
 * `guardsound` (compiler_functions.go, `paramPrefixValue`, ref 54d4148a).
 */
export function parsePlaySndValue(
  value: string,
  unprefixed: SoundRef["source"] = "own",
): SoundRef | null {
  const match = value.trim().match(PLAYSND_VALUE);
  if (match === null) return null;
  const prefix = (match[1] ?? "").toLowerCase();
  let source: SoundRef["source"] = "common";
  if (prefix === "s") source = "own";
  if (prefix === "") source = unprefixed;
  return { group: Number(match[2]), sample: Number(match[3]), source };
}

export function soundReferences(
  stateDefs: readonly StateDef[],
): SoundReferences {
  const byState = new Map<number, SoundRef[]>();
  const playedBy = new Map<string, number[]>();

  for (const stateDef of stateDefs) {
    for (const controller of stateDef.controllers) {
      if (controller.type.toLowerCase() !== "playsnd") continue;
      const ref = parsePlaySndValue(controller.parameters.value ?? "");
      if (ref === null) continue;

      const refs = byState.get(stateDef.number) ?? [];
      const known = refs.some(
        (r) =>
          r.group === ref.group &&
          r.sample === ref.sample &&
          r.source === ref.source,
      );
      if (!known) refs.push(ref);
      byState.set(stateDef.number, refs);

      if (ref.source === "own") {
        const key = soundKey(ref.group, ref.sample);
        const states = playedBy.get(key) ?? [];
        if (!states.includes(stateDef.number)) states.push(stateDef.number);
        playedBy.set(key, states);
      }
    }
  }
  for (const states of playedBy.values()) states.sort((a, b) => a - b);
  return { byState, playedBy };
}

export interface PlayedSound {
  state: number;
  group: number;
  sample: number;
  /** The controller parameter that names it. */
  via: "PlaySnd" | "hitsound" | "guardsound";
}

/**
 * The sounds of the character's own `.snd` that a state plays, each by the
 * parameter that names it: a `PlaySnd`, or a HitDef's `hitsound` and
 * `guardsound` (the engine's own sounds, `F` or nothing, are not in the `.snd`).
 * A sound named by an expression is not here, nor is a negative group, which
 * plays nothing (char.go `playSound`, ref 54d4148a).
 */
export function ownSoundsPlayed(stateDefs: readonly StateDef[]): PlayedSound[] {
  const played: PlayedSound[] = [];
  for (const stateDef of stateDefs) {
    for (const controller of stateDef.controllers) {
      const type = controller.type.toLowerCase();
      if (type === "playsnd") {
        const ref = parsePlaySndValue(controller.parameters.value ?? "");
        if (ref !== null && isOwnSound(ref)) {
          played.push({ state: stateDef.number, ...pick(ref), via: "PlaySnd" });
        }
      }
      if (type === "hitdef") {
        for (const via of ["hitsound", "guardsound"] as const) {
          const ref = parsePlaySndValue(
            controller.parameters[via] ?? "",
            "common",
          );
          if (ref !== null && isOwnSound(ref)) {
            played.push({ state: stateDef.number, ...pick(ref), via });
          }
        }
      }
    }
  }
  return played;
}

function isOwnSound(ref: SoundRef): boolean {
  return ref.source === "own" && ref.group >= 0;
}

function pick(ref: SoundRef): { group: number; sample: number } {
  return { group: ref.group, sample: ref.sample };
}
