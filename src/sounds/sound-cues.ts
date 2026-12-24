// The sounds a state plays with its animation (item 034): a `PlaySnd` whose
// only condition is a plain time (`Time = 3`) or a plain frame (`AnimElem = 2`)
// of the state is a cue; one that depends on anything else (a hit, a variable,
// `Time >= 3`) or names its sound by an expression cannot be told from the data
// and is only counted, to be said once. Sounds of the engine's common set (`F`
// prefix) are not in the character's `.snd`: neither played nor counted.
import type { Controller, StateDef } from "../wasm/types.ts";
import { parsePlaySndValue } from "./sound-references.ts";

export interface SoundCue {
  /** `time`: ticks from the start of the state. `frame`: the frame of the animation, counted from 1. */
  kind: "time" | "frame";
  at: number;
  group: number;
  sample: number;
}

export interface SoundPlan {
  cues: SoundCue[];
  /** PlaySnd that cannot be told: a condition, or an expression for the sound. */
  undecided: number;
}

const TIME = /^time\s*=\s*(\d+)$/i;
const FRAME = /^animelem\s*=\s*(\d+)$/i;

function plainCondition(
  line: string,
): { kind: "time" | "frame"; at: number } | null {
  const text = line.trim();
  const time = text.match(TIME);
  if (time !== null) return { kind: "time", at: Number(time[1]) };
  const frame = text.match(FRAME);
  if (frame !== null) return { kind: "frame", at: Number(frame[1]) };
  return null;
}

/**
 * The groups of conditions a controller runs under: each group is lines that
 * must all hold, any group is enough. A `.cns` controller has its `triggerall`
 * and its numbered groups; one made from a `.zss` script has the conditions of
 * the blocks around it, all at once.
 */
function conditionGroups(controller: Controller): string[][] | null {
  if (controller.triggerGroups === undefined) {
    return [controller.triggers];
  }
  if ((controller.triggerAll ?? []).length > 0) return null;
  return controller.triggerGroups;
}

export function planSoundCues(states: readonly StateDef[]): SoundPlan {
  const cues: SoundCue[] = [];
  let undecided = 0;

  for (const stateDef of states) {
    for (const controller of stateDef.controllers) {
      if (controller.type.toLowerCase() !== "playsnd") continue;
      const ref = parsePlaySndValue(controller.parameters.value ?? "");
      if (ref !== null && ref.source === "common") continue;

      const groups = conditionGroups(controller);
      const plain =
        groups === null || groups.length === 0
          ? null
          : groups.map((group) =>
              group.length === 1 ? plainCondition(group[0] ?? "") : null,
            );
      if (ref === null || plain === null || plain.some((p) => p === null)) {
        undecided += 1;
        continue;
      }
      for (const when of plain) {
        if (when === null) continue;
        cues.push({
          kind: when.kind,
          at: when.at,
          group: ref.group,
          sample: ref.sample,
        });
      }
    }
  }
  return { cues, undecided };
}

export interface SoundEffects {
  play(group: number, sample: number): void;
  /** Whether the character has sounds to play yet; absent, it is taken to. */
  hasSounds?(): boolean;
}

export interface CuePlayer {
  setPlan(plan: SoundPlan): void;
  setEnabled(enabled: boolean): void;
  /** A playback starts, or goes on, after `elapsedTicks` of the state: schedules the time cues still to come. */
  start(elapsedTicks: number): void;
  /** The frame of this index (from 0) is shown: plays the cues of that frame. */
  frameShown(index: number): void;
  /** Cancels what is scheduled. */
  stop(): void;
}

export function createCuePlayer(
  effects: SoundEffects,
  msPerTick: number,
): CuePlayer {
  let plan: SoundPlan = { cues: [], undecided: 0 };
  let enabled = false;
  let timers: ReturnType<typeof setTimeout>[] = [];

  function stop(): void {
    for (const timer of timers) clearTimeout(timer);
    timers = [];
  }

  return {
    setPlan(next) {
      stop();
      plan = next;
    },
    setEnabled(value) {
      enabled = value;
      if (!enabled) stop();
    },
    start(elapsedTicks) {
      stop();
      if (!enabled) return;
      for (const cue of plan.cues) {
        if (cue.kind !== "time" || cue.at < elapsedTicks) continue;
        timers.push(
          setTimeout(
            () => effects.play(cue.group, cue.sample),
            (cue.at - elapsedTicks) * msPerTick,
          ),
        );
      }
    },
    frameShown(index) {
      if (!enabled) return;
      for (const cue of plan.cues) {
        if (cue.kind === "frame" && cue.at === index + 1) {
          effects.play(cue.group, cue.sample);
        }
      }
    },
    stop,
  };
}
