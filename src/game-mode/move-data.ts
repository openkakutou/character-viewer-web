// What a creator checks of a move beside it: how long it takes and what it
// does. Two halves with two sources. The timing is computed here from the
// animation the state plays: the ticks of each frame (`.air`, read) cut at the
// frames that carry an attack box (`Clsn1`, read): startup is what comes
// before the first, active spans the first to the last, recovery is the rest.
// That is the animation's own length, not the state's: a state that changes
// animation, or leaves early, is not followed. Damage and flags are read from
// the state's `HitDef` as written, not computed: an expression is said to be
// one, and a parameter the `HitDef` does not set is said not to be set.
import { t } from "../i18n/i18n.ts";
import { effectiveTickDuration } from "../viewer/animation-timing.ts";
import type { Animation, StateDef } from "../wasm/types.ts";

/** A run of frames that carry an attack box, and the ticks without one that follow it before the next run. */
export interface ActivePart {
  ticks: number;
  gapAfter: number | null;
}

export interface MoveTiming {
  startup: number;
  /** The runs of attack boxes, with the gaps between them: a move that hits several times. */
  active: ActivePart[];
  recovery: number;
  total: number;
}

export interface HitInfo {
  /** The damage when it is a plain number; `null` for an expression or when not set. */
  damage: string | null;
  /** The damage on guard when it is a plain non-zero number. */
  guardDamage: string | null;
  /** As written; `null` when the `HitDef` does not write it. */
  hitFlag: string | null;
  guardFlag: string | null;
  /** The other HitDefs of the state. */
  more: number;
}

/** What Ikemen GO takes when a `HitDef` writes no `hitflag` or `guardflag` (char.go l.749-750). */
export const DEFAULT_HIT_FLAG = "MAF";
export const DEFAULT_GUARD_FLAG = "none";

export function moveTiming(animation: Animation): MoveTiming | null {
  const frames = animation.frames;
  let first = -1;
  let last = -1;
  frames.forEach((frame, index) => {
    if (frame.clsn1.length === 0) return;
    if (first === -1) first = index;
    last = index;
  });
  if (first === -1) return null;
  let startup = 0;
  let recovery = 0;
  const active: ActivePart[] = [];
  let total = 0;
  frames.forEach((frame, index) => {
    const ticks = effectiveTickDuration(frame);
    total += ticks;
    if (index < first) {
      startup += ticks;
    } else if (index > last) {
      recovery += ticks;
    } else if (frame.clsn1.length > 0) {
      const previous = frames[index - 1];
      const continues = previous !== undefined && previous.clsn1.length > 0;
      const part = active[active.length - 1];
      if (continues && part !== undefined) part.ticks += ticks;
      else active.push({ ticks, gapAfter: null });
    } else {
      const part = active[active.length - 1];
      if (part !== undefined) part.gapAfter = (part.gapAfter ?? 0) + ticks;
    }
  });
  return { startup, active, recovery, total };
}

const NUMBER = /^-?\d+$/;

export function hitDefOf(stateDef: StateDef | undefined): HitInfo | null {
  if (stateDef === undefined) return null;
  const hitDefs = stateDef.controllers.filter(
    (controller) => controller.type.toLowerCase() === "hitdef",
  );
  const first = hitDefs[0];
  if (first === undefined) return null;
  const [hit, guard] = (first.parameters.damage ?? "")
    .split(",")
    .map((part) => part.trim());
  const flag = (value: string | undefined): string | null =>
    value === undefined || value.trim() === "" ? null : value.trim();
  return {
    damage: hit !== undefined && NUMBER.test(hit) ? hit : null,
    guardDamage:
      guard !== undefined && NUMBER.test(guard) && Number(guard) !== 0
        ? guard
        : null,
    hitFlag: flag(first.parameters.hitflag),
    guardFlag: flag(first.parameters.guardflag),
    more: hitDefs.length - 1,
  };
}

/** A flag as written, or what the game takes when it is not written, said to be the default. */
function flagText(written: string | null, byDefault: string): string {
  if (written !== null) return written;
  return t("moveData.default", "{{value}} (default)", { value: byDefault });
}

function activeText(parts: readonly ActivePart[]): string {
  return parts
    .map((part) =>
      part.gapAfter === null
        ? String(part.ticks)
        : `${part.ticks} (${part.gapAfter})`,
    )
    .join(" ");
}

/** The line under a move's name, in the current language; `null` when there is nothing to say. */
export function moveDataText(
  timing: MoveTiming | null,
  hit: HitInfo | null,
  /** Say that there is neither, when both are missing, instead of nothing (the state is read, it just does not attack). */
  whenEmpty = false,
): string | null {
  if (timing === null && hit === null && !whenEmpty) return null;
  const timingText =
    timing === null
      ? t("moveData.noAttackBox", "No attack box in its animation")
      : t(
          "moveData.timing",
          "Startup {{startup}} · Active {{active}} · Recovery {{recovery}} ticks ({{total}} in all)",
          {
            startup: String(timing.startup),
            active: activeText(timing.active),
            recovery: String(timing.recovery),
            total: String(timing.total),
          },
        );
  if (hit === null) {
    const none = t("moveData.noHitDef", "no HitDef in this state");
    return `${timingText} — ${none}`;
  }
  const damage =
    hit.damage === null
      ? t("moveData.damageExpression", "Damage by an expression")
      : t("moveData.damage", "Damage {{damage}}", { damage: hit.damage });
  const guardDamage =
    hit.guardDamage === null
      ? ""
      : t("moveData.guardDamage", " ({{damage}} on guard)", {
          damage: hit.guardDamage,
        });
  const hits = t("moveData.hits", "Hits {{flags}}", {
    flags: flagText(hit.hitFlag, DEFAULT_HIT_FLAG),
  });
  const guard = t("moveData.guard", "Guard {{flags}}", {
    flags: flagText(hit.guardFlag, t("moveData.noGuard", DEFAULT_GUARD_FLAG)),
  });
  const more =
    hit.more === 0
      ? ""
      : t("moveData.more", " (and {{count}} more HitDef)", {
          count: String(hit.more),
        });
  return `${timingText} — ${damage}${guardDamage} · ${hits} · ${guard}${more}`;
}
