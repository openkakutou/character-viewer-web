// What the Commands section says of a state under its name: each attack apart
// when there are several, why one never comes, where the state goes when it
// does no damage itself, and which attacks it can be cancelled into and from.
// Read from the character's text (character-text/); every state named is a link.
import {
  type Cancel,
  type CancelReader,
  readCancels,
} from "../character-text/cancels.ts";
import {
  type AttackReader,
  type StateAttack,
  type StatePath,
  readAttacks,
} from "../character-text/state-attacks.ts";
import { t } from "../i18n/i18n.ts";
import {
  LINK_SLOT,
  type SectionNavigation,
  createLink,
  sentenceWithLinks,
} from "../shell/navigation.ts";
import type { StateMark } from "../viewer/state-source.ts";
import type { CharacterData, StateDef } from "../wasm/types.ts";
import { attackText, neverText } from "./move-data.ts";

/** The states with no attack a sentence names one by one: the others are counted. */
const IDLE_STATES_SHOWN = 3;
/** A list of cancels no longer than this is open from the start. */
const CANCELS_OPEN = 6;
/** The commands named beside a state they lead to. */
const COMMANDS_SHOWN = 2;

export interface StateFactsOptions {
  character: CharacterData;
  navigation?: SectionNavigation;
  showStateSource?: (states: number[], mark?: StateMark) => void;
  /** The commands that lead to a state, by name. */
  commandsTo: (state: number) => string[];
}

export interface StateFacts {
  /** The attacks of a state; `null` when the files read do not define it. */
  attacksOf(state: number): StateAttack[] | null;
  /** The lines under the state's own: nothing when there is nothing more to say. */
  render(state: number): HTMLElement[];
}

function paragraph(className: string, ...content: (Node | string)[]) {
  const element = document.createElement("p");
  element.className = className;
  element.append(...content);
  return element;
}

/** Whether an attack takes life for certain never, or takes none. */
function isHarmless(attack: StateAttack): boolean {
  return attack.never !== null || attack.hit === null || attack.hit.value === 0;
}

export function createStateFacts(options: StateFactsOptions): StateFacts {
  const { character, navigation } = options;
  const states = new Map(
    character.stateDefs.map((state) => [state.number, state] as const),
  );
  let attacks: AttackReader | null = null;
  let cancels: CancelReader | null = null;

  function attackReader(): AttackReader {
    attacks ??= readAttacks(character);
    return attacks;
  }

  function cancelReader(): CancelReader {
    cancels ??= readCancels([
      ...character.commands.states,
      ...character.stateDefs,
    ]);
    return cancels;
  }

  function attacksOf(state: number): StateAttack[] | null {
    const stateDef = states.get(state);
    return stateDef === undefined ? null : attackReader().attacksOf(stateDef);
  }

  function stateLink(state: number, from: string): HTMLElement {
    return createLink(
      navigation,
      { section: "commands", state },
      t("commandList.leadsState", "State {{number}}", {
        number: String(state),
      }),
      `commands:${from}:${state}`,
    );
  }

  function sourceButton(state: number, attack: StateAttack): HTMLElement[] {
    const show = options.showStateSource;
    if (show === undefined) return [];
    const button = document.createElement("wuik-button");
    button.className = "command-list__source command-list__source--attack";
    button.setAttribute("variant", "ghost");
    button.textContent = t("stateSource.button", "See the source");
    button.addEventListener("click", () =>
      show([state], {
        kind: "attack",
        type: attack.type,
        index: attack.index,
      }),
    );
    return [button];
  }

  function attackItem(state: number, attack: StateAttack): HTMLElement {
    const item = document.createElement("li");
    item.className = "command-list__attack";
    item.append(paragraph("command-list__attack-text", attackText(attack)));
    const when = document.createElement("code");
    when.className = "command-list__attack-when";
    when.textContent = attack.when
      .map((lines) => lines.join(" && "))
      .join(" || ");
    item.append(when, ...sourceButton(state, attack));
    const never = neverText(attack);
    if (never !== null) item.append(paragraph("command-list__never", never));
    return item;
  }

  function renderAttacks(state: number, found: StateAttack[]): HTMLElement[] {
    const [first] = found;
    if (first === undefined) return [];
    if (found.length === 1) {
      const never = neverText(first);
      return never === null ? [] : [paragraph("command-list__never", never)];
    }
    const list = document.createElement("ol");
    list.className = "command-list__attacks";
    list.setAttribute(
      "aria-label",
      t("commandList.attacksLabel", "Attacks of state {{number}}", {
        number: String(state),
      }),
    );
    // The list scrolls when it is long, so the keyboard must reach it.
    list.tabIndex = 0;
    list.append(...found.map((attack) => attackItem(state, attack)));
    return [list];
  }

  /** "State 3101 (Damage 50)": a state gone to, with what it does. */
  function pathItem(path: StatePath): Node {
    const fragment = document.createDocumentFragment();
    fragment.append(stateLink(path.state, "path"), ` (${briefOf(path.state)})`);
    return fragment;
  }

  function briefOf(state: number): string {
    const found = attacksOf(state);
    if (found === null) {
      return t("commandList.path.notRead", "not in the files read");
    }
    const [only] = found;
    if (only === undefined) return t("commandList.path.noAttack", "no attack");
    if (found.length > 1) {
      return t("moveData.attacks", "{{count}} attacks", {
        count: String(found.length),
      });
    }
    return attackText(only).split(" · ")[0] ?? "";
  }

  function pathSentence(how: StatePath["how"]): string {
    switch (how) {
      case "change":
        return t("commandList.path.change", "Changes to {{states}}", {
          states: LINK_SLOT,
        });
      case "helper":
        return t("commandList.path.helper", "Makes a helper in {{states}}", {
          states: LINK_SLOT,
        });
      case "hit":
        return t(
          "commandList.path.hit",
          "When it hits, puts the player in {{states}}",
          { states: LINK_SLOT },
        );
      case "counter":
        return t(
          "commandList.path.counter",
          "When it catches an attack (ReversalDef), puts the player in {{states}}",
          { states: LINK_SLOT },
        );
    }
  }

  function renderPath(
    how: StatePath["how"],
    paths: readonly StatePath[],
  ): HTMLElement | null {
    const same = paths.filter((path) => path.how === how);
    if (same.length === 0) return null;
    const attacking = same.filter(
      (path) => (attacksOf(path.state) ?? []).length > 0,
    );
    const idle = same.filter((path) => !attacking.includes(path));
    const shown = [...attacking, ...idle.slice(0, IDLE_STATES_SHOWN)];
    const line = paragraph(
      "command-list__path",
      sentenceWithLinks(pathSentence(how), shown.map(pathItem), ", "),
    );
    const rest = idle.length - IDLE_STATES_SHOWN;
    if (rest > 0) {
      line.append(
        t("commandList.path.more", " and {{count}} more with no attack", {
          count: String(rest),
        }),
      );
    }
    return line;
  }

  /** Where the state goes, when it does no damage itself; what its hits lead to, always. */
  function renderPaths(stateDef: StateDef, found: StateAttack[]) {
    const { states: paths, untold } = attackReader().pathsOf(stateDef);
    const harmless = found.every(isHarmless);
    const lines: (HTMLElement | null)[] = [
      renderPath("hit", paths),
      renderPath("counter", paths),
    ];
    if (harmless) {
      lines.push(renderPath("change", paths), renderPath("helper", paths));
      if (untold.length > 0) {
        const text = t(
          "commandList.path.untold",
          "Also goes to a state its text computes: {{expressions}}",
          { expressions: untold.join("; ") },
        );
        lines.push(paragraph("command-list__path", text));
      }
    }
    return lines.filter((line) => line !== null);
  }

  function cancelItem(cancel: Cancel): Node {
    const fragment = document.createDocumentFragment();
    fragment.append(stateLink(cancel.state, "cancel"));
    const names = options.commandsTo(cancel.state);
    if (names.length > 0) {
      const shown = names.slice(0, COMMANDS_SHOWN).join(", ");
      const more = names.length > COMMANDS_SHOWN ? "…" : "";
      fragment.append(` (${shown}${more})`);
    }
    return fragment;
  }

  function needsSentence(needs: Cancel["needs"]): string {
    switch (needs) {
      case "contact":
        return t(
          "commandList.cancel.contact",
          "Once it touches, hit or guarded: {{states}}",
          { states: LINK_SLOT },
        );
      case "hit":
        return t("commandList.cancel.hit", "Once it hits: {{states}}", {
          states: LINK_SLOT,
        });
      case null:
        return t(
          "commandList.cancel.any",
          "Whether it touches or not: {{states}}",
          { states: LINK_SLOT },
        );
    }
  }

  function renderCancelList(
    summaryText: string,
    list: readonly Cancel[],
  ): HTMLElement {
    const details = document.createElement("details");
    details.className = "command-list__cancels";
    details.open = list.length <= CANCELS_OPEN;
    const summary = document.createElement("summary");
    summary.textContent = summaryText;
    details.append(summary);
    for (const needs of ["hit", "contact", null] as const) {
      const same = list.filter((cancel) => cancel.needs === needs);
      if (same.length === 0) continue;
      details.append(
        paragraph(
          "command-list__cancel-states",
          sentenceWithLinks(needsSentence(needs), same.map(cancelItem), ", "),
        ),
      );
    }
    return details;
  }

  function renderCancels(stateDef: StateDef): HTMLElement[] {
    if (stateDef.moveType !== "A") return [];
    const into = cancelReader().into(stateDef.number);
    const from = cancelReader().from(stateDef.number);
    const lists: HTMLElement[] = [];
    if (into.length === 0) {
      lists.push(
        paragraph(
          "command-list__path",
          t(
            "commandList.cancel.none",
            "The files name no attack it can be cancelled into.",
          ),
        ),
      );
    } else {
      const summary = t(
        "commandList.cancel.into",
        "Can be cancelled into: {{count}}",
        { count: String(into.length) },
      );
      lists.push(renderCancelList(summary, into));
    }
    if (from.length > 0) {
      const summary = t(
        "commandList.cancel.from",
        "Attacks that can be cancelled into it: {{count}}",
        { count: String(from.length) },
      );
      lists.push(renderCancelList(summary, from));
    }
    return lists;
  }

  return {
    attacksOf,
    render(state) {
      const stateDef = states.get(state);
      const found = attacksOf(state);
      if (stateDef === undefined || found === null) return [];
      return [
        ...renderAttacks(state, found),
        ...renderPaths(stateDef, found),
        ...renderCancels(stateDef),
      ];
    },
  };
}
