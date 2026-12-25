// What a creator checks of a move beside it: how long it takes and what it
// does. Two halves with two sources. The timing is computed here from the
// animation the state plays: the ticks of each frame (`.air`, read) cut at the
// frames that carry an attack box (`Clsn1`, read): startup is what comes
// before the first, active spans the first to the last, recovery is the rest.
// That is the animation's own length, not the state's: a state that changes
// animation, or leaves early, is not followed. The attacks are read from the
// state's text (character-text/state-attacks.ts); this puts them in words.
import type {
  NeverReason,
  StateAttack,
  WrittenNumber,
} from "../character-text/state-attacks.ts";
import { t } from "../i18n/i18n.ts";
import { effectiveTickDuration } from "../viewer/animation-timing.ts";
import type { Animation } from "../wasm/types.ts";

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

/** The variables an attack's numbers name one by one: the others are counted. */
const READS_SHOWN = 4;

/** A number as written, with its value first when it had to be computed. */
function numberText(number: WrittenNumber): string {
  if (number.value === null || String(number.value) === number.text) {
    return number.text;
  }
  return `${number.value} = ${number.text}`;
}

function dependsText(numbers: readonly (WrittenNumber | null)[]): string {
  const reads = [...new Set(numbers.flatMap((number) => number?.reads ?? []))];
  if (reads.length === 0) return "";
  const variables = reads.slice(0, READS_SHOWN).join("; ");
  if (reads.length <= READS_SHOWN) {
    return t("moveData.depends", " · Depends on {{variables}}", { variables });
  }
  return t(
    "moveData.dependsMore",
    " · Depends on {{variables}} and {{count}} more",
    { variables, count: String(reads.length - READS_SHOWN) },
  );
}

function lifeText(attack: StateAttack): string {
  const { hit } = attack;
  if (hit === null) {
    return t("moveData.lifeNone", "TargetLifeAdd with no value written");
  }
  if (hit.value !== null && hit.value < 0) {
    return t(
      "moveData.lifeTaken",
      "Takes {{life}} life from the opponent it holds (TargetLifeAdd)",
      { life: String(-hit.value) },
    );
  }
  const life = t(
    "moveData.lifeAdded",
    "Adds {{life}} to the life of the opponent it holds (TargetLifeAdd)",
    { life: numberText(hit) },
  );
  return `${life}${dependsText([hit])}`;
}

/** What an attack does, in the current language: its damage as written, computed when it can be, and what it hits. */
export function attackText(attack: StateAttack): string {
  if (attack.type === "TargetLifeAdd") return lifeText(attack);
  const { hit, guard } = attack;
  const damage =
    hit === null
      ? t("moveData.damageNone", "Damage 0 (none written)")
      : t("moveData.damage", "Damage {{damage}}", { damage: numberText(hit) });
  const guardDamage =
    guard === null || guard.value === 0
      ? ""
      : t("moveData.guardDamage", " ({{damage}} on guard)", {
          damage: numberText(guard),
        });
  const hits = t("moveData.hits", "Hits {{flags}}", {
    flags: flagText(attack.hitFlag, DEFAULT_HIT_FLAG),
  });
  const guards = t("moveData.guard", "Guard {{flags}}", {
    flags: flagText(
      attack.guardFlag,
      t("moveData.noGuard", DEFAULT_GUARD_FLAG),
    ),
  });
  const depends = dependsText([hit, guard]);
  const text = `${damage}${guardDamage}${depends} · ${hits} · ${guards}`;
  if (attack.type === "HitDef") return text;
  return t("moveData.projectile", "Projectile: {{text}}", { text });
}

function reasonText(reason: NeverReason): string {
  switch (reason.kind) {
    case "false":
      return t("moveData.never.false", "“{{trigger}}” is never true", {
        trigger: reason.trigger,
      });
    case "element": {
      const animation = String(reason.animation);
      if (reason.elements === 1) {
        return t(
          "moveData.never.elementOne",
          "it waits for “{{trigger}}”, and animation {{animation}} has 1 element",
          { trigger: reason.trigger, animation },
        );
      }
      return t(
        "moveData.never.element",
        "it waits for “{{trigger}}”, and animation {{animation}} has {{elements}} elements",
        {
          trigger: reason.trigger,
          animation,
          elements: String(reason.elements),
        },
      );
    }
    case "time":
      return t(
        "moveData.never.time",
        "it waits for “{{trigger}}”, and the state ends with animation {{animation}}, after {{ticks}} ticks",
        {
          trigger: reason.trigger,
          animation: String(reason.animation),
          ticks: String(reason.ticks),
        },
      );
    case "no-box": {
      const animation = String(reason.animation);
      if (reason.after === null) {
        return t(
          "moveData.never.noBox",
          "animation {{animation}} has no attack box (Clsn1)",
          { animation },
        );
      }
      return t(
        "moveData.never.noBoxAfter",
        "it starts at “{{trigger}}”, and animation {{animation}} has no attack box (Clsn1) from there on",
        { trigger: reason.after, animation },
      );
    }
  }
}

/** Why an attack never comes, as a sentence; `null` when it may. */
export function neverText(attack: StateAttack): string | null {
  if (attack.never === null) return null;
  const reasons = attack.never.map(reasonText).join("; ");
  return t("moveData.neverComes", "This hit never comes: {{reasons}}.", {
    reasons,
  });
}

function attacksText(attacks: readonly StateAttack[]): string {
  const [only] = attacks;
  if (only === undefined) {
    return t(
      "moveData.noAttack",
      "no attack in this state (HitDef, Projectile, TargetLifeAdd)",
    );
  }
  if (attacks.length === 1) return attackText(only);
  return t("moveData.attacks", "{{count}} attacks", {
    count: String(attacks.length),
  });
}

/** The line under a move's name, in the current language; `null` when there is nothing to say. `attacks` is `null` when the state is not in the files read. */
export function moveDataText(
  timing: MoveTiming | null,
  attacks: readonly StateAttack[] | null,
): string | null {
  if (timing === null && attacks === null) return null;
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
  if (attacks === null) return timingText;
  return `${timingText} — ${attacksText(attacks)}`;
}
