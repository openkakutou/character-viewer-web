// The Checks section: what a creator who checks a character is told it lacks
// (see `checks.ts`), one line to a problem, with the thing the line names as a
// link to its section. Read only: nothing is changed or run.
import { onLocaleChange, t } from "../i18n/i18n.ts";
import {
  LINK_SLOT,
  type NavTarget,
  type SectionNavigation,
  createLink,
  sentenceWithLinks,
} from "../shell/navigation.ts";
import { setSectionHeader } from "../shell/section-header.ts";
import type { SourceRequest } from "../shell/state-source-dialog.ts";
import type { CharacterData } from "../wasm/types.ts";
import { type Finding, checkCharacter, isNote } from "./checks.ts";

export interface ChecksSectionOptions {
  navigation?: SectionNavigation;
  /** Opens the lines a problem is about, each with the line to point at. */
  showSource?: (requests: SourceRequest[]) => void;
}

/** The sprites a note lists before saying how many more there are. */
const NOTE_LISTED = 60;

let currentUnsubscribeLocale: (() => void) | undefined;

/** "0 to 11, 13, 15 to 17" for the numbers given in ascending order; the first eight runs, then "…". */
function imageRanges(images: readonly number[]): string {
  const runs: string[] = [];
  let start = 0;
  while (start < images.length) {
    let end = start;
    while (images[end + 1] === (images[end] ?? 0) + 1) end += 1;
    if (end === start) {
      runs.push(String(images[start]));
    } else if (end === start + 1) {
      runs.push(`${images[start]}, ${images[end]}`);
    } else {
      runs.push(
        t("checks.range", "{{first}} to {{last}}", {
          first: String(images[start]),
          last: String(images[end]),
        }),
      );
    }
    start = end + 1;
  }
  if (runs.length > 8) return `${runs.slice(0, 8).join(", ")}, …`;
  return runs.join(", ");
}

export function renderChecksSection(
  root: HTMLElement,
  character: CharacterData | null,
  options: ChecksSectionOptions = {},
): void {
  currentUnsubscribeLocale?.();
  currentUnsubscribeLocale = undefined;
  root.replaceChildren();
  if (character === null) return;
  const checked = checkCharacter(character);
  const problems = checked.findings.filter((finding) => !isNote(finding));
  const notes = checked.findings.filter(isNote);

  const panel = document.createElement("div");
  panel.className = "checks";
  const header = document.createElement("wuik-section-header");
  header.className = "checks__header";
  const summary = document.createElement("p");
  summary.className = "checks__summary";
  summary.setAttribute("role", "status");
  const list = document.createElement("ul");
  list.className = "checks__problems";
  const noteBox = document.createElement("details");
  noteBox.className = "checks__notes";
  root.appendChild(panel);
  panel.append(header, summary, list, noteBox);

  const link = (target: NavTarget, label: string, key: string): HTMLElement =>
    createLink(options.navigation, target, label, key);

  function stateLinks(states: readonly number[], key: string): HTMLElement[] {
    return states.map((state) =>
      link(
        { section: "commands", state },
        String(state),
        `checks:${key}:${state}`,
      ),
    );
  }

  /** A ghost button after a line, that opens the lines the problem is about. */
  function sourceButton(requests: SourceRequest[]): HTMLElement | null {
    const show = options.showSource;
    if (show === undefined) return null;
    const button = document.createElement("wuik-button");
    button.className = "checks__source";
    button.setAttribute("variant", "ghost");
    button.textContent = t("stateSource.button", "See the source");
    button.addEventListener("click", () => show(requests));
    return button;
  }

  function lineFor(finding: Finding, index: number): DocumentFragment | null {
    const key = String(index);
    switch (finding.kind) {
      case "missing-animation": {
        const line = document.createDocumentFragment();
        line.append(
          t(
            "checks.missingAnimation",
            "Animation {{number}} is not in the .air, and the engine's common states play it.",
            { number: String(finding.number) },
          ),
        );
        if (finding.playedBy.length > 0) {
          const sentence = t(
            finding.playedBy.length === 1
              ? "checks.playedByOne"
              : "checks.playedByMany",
            finding.playedBy.length === 1
              ? " Played by state {{states}}."
              : " Played by states {{states}}.",
            { states: LINK_SLOT },
          );
          line.append(
            sentenceWithLinks(
              sentence,
              stateLinks(finding.playedBy, key),
              ", ",
            ),
          );
        }
        return line;
      }
      case "state-without-animation": {
        const sentence = t(
          finding.states.length === 1
            ? "checks.stateWithoutAnimationOne"
            : "checks.stateWithoutAnimationMany",
          finding.states.length === 1
            ? "Animation {{animation}} is played by state {{states}}, and the .air does not define it."
            : "Animation {{animation}} is played by states {{states}}, and the .air does not define it.",
          { animation: String(finding.animation), states: LINK_SLOT },
        );
        const line = sentenceWithLinks(
          sentence,
          stateLinks(finding.states, key),
          ", ",
        );
        const button = sourceButton(
          finding.states.map((state) => ({ state, mark: { kind: "anim" } })),
        );
        if (button !== null) line.append(" ", button);
        return line;
      }
      case "missing-sprites": {
        const line = document.createDocumentFragment();
        const several = finding.images.length > 1;
        line.append(
          several
            ? t(
                "checks.missingSprites",
                "Group {{group}}: {{count}} sprites are not in the sprite sheet (images {{images}}).",
                {
                  group: String(finding.group),
                  images: imageRanges(finding.images),
                  count: String(finding.images.length),
                },
              )
            : t(
                "checks.missingSprite",
                "Sprite {{group}}, {{image}} is not in the sprite sheet.",
                {
                  group: String(finding.group),
                  image: String(finding.images[0]),
                },
              ),
        );
        if (finding.animations.length > 0) {
          const one = finding.animations.length === 1;
          const keyName = `checks.namedBy${one ? "One" : "Many"}${several ? "Them" : ""}`;
          const defaults = {
            namedByOne: " Animation {{animations}} names it.",
            namedByMany: " {{count}} animations name it: {{animations}}.",
            namedByOneThem: " Animation {{animations}} names them.",
            namedByManyThem: " {{count}} animations name them: {{animations}}.",
          };
          const sentence = t(
            keyName,
            defaults[keyName.slice("checks.".length) as keyof typeof defaults],
            {
              count: String(finding.animations.length),
              animations: LINK_SLOT,
            },
          );
          const links = finding.animations.map((number) =>
            link(
              { section: "animation", number },
              String(number),
              `checks:${key}:${number}`,
            ),
          );
          line.append(sentenceWithLinks(sentence, links, ", "));
        }
        if (finding.selectScreen) {
          line.append(
            several
              ? t(
                  "checks.selectScreenReadsThem",
                  " The select screen reads them.",
                )
              : t("checks.selectScreenReads", " The select screen reads it."),
          );
        }
        return line;
      }
      case "missing-state": {
        const sentence = t(
          finding.from.length === 1
            ? "checks.missingStateOne"
            : "checks.missingStateMany",
          finding.from.length === 1
            ? "State {{state}} is named by a ChangeState of state {{from}}, and no file defines it."
            : "State {{state}} is named by a ChangeState of states {{from}}, and no file defines it.",
          { state: String(finding.state), from: LINK_SLOT },
        );
        const line = sentenceWithLinks(
          sentence,
          stateLinks(finding.from, key),
          ", ",
        );
        const button = sourceButton(
          finding.from.map((state) => ({
            state,
            mark: { kind: "changeState", target: finding.state },
          })),
        );
        if (button !== null) line.append(" ", button);
        return line;
      }
      case "unused-sprite":
        return null;
    }
  }

  function paint(): void {
    setSectionHeader(
      header,
      t("checks.heading", "Checks"),
      t(
        "checks.description",
        "What a character lacks: the animations the engine's common states play, the portraits the select screen reads, the sprites and states its own files name and do not define. Each line names what it is about: click it to open it. Nothing is run: a state or an animation chosen by an expression is not followed.",
      ),
    );

    if (problems.length === 0) {
      const { animations, sprites, states } = checked.counts;
      summary.textContent = t(
        "checks.summaryNone",
        "Nothing missing: {{animations}}, {{sprites}} and {{states}} looked at.",
        {
          animations:
            animations === 1
              ? t("checks.animationsOne", "1 animation")
              : t("checks.animations", "{{count}} animations", {
                  count: String(animations),
                }),
          sprites:
            sprites === 1
              ? t("checks.spritesOne", "1 sprite")
              : t("checks.spritesMany", "{{count}} sprites", {
                  count: String(sprites),
                }),
          states:
            states === 1
              ? t("checks.statesOne", "1 state")
              : t("checks.statesMany", "{{count}} states", {
                  count: String(states),
                }),
        },
      );
    } else {
      summary.textContent =
        problems.length === 1
          ? t("checks.summaryOne", "1 problem found.")
          : t("checks.summaryMany", "{{count}} problems found.", {
              count: String(problems.length),
            });
    }

    list.replaceChildren();
    list.hidden = problems.length === 0;
    list.className = problems.length === 0 ? "" : "checks__problems";
    problems.forEach((finding, index) => {
      const content = lineFor(finding, index);
      if (content === null) return;
      const item = document.createElement("li");
      item.append(content);
      list.appendChild(item);
    });

    noteBox.replaceChildren();
    noteBox.hidden = notes.length === 0;
    if (notes.length > 0) {
      const title = document.createElement("summary");
      title.textContent =
        notes.length === 1
          ? t("checks.notesOne", "1 sprite is used by no animation")
          : t(
              "checks.notesMany",
              "{{count}} sprites are used by no animation",
              {
                count: String(notes.length),
              },
            );
      const names = document.createElement("p");
      const items = notes.slice(0, NOTE_LISTED).flatMap((note, index) => {
        if (note.kind !== "unused-sprite") return [];
        return [
          link(
            { section: "sprites", group: note.group, image: note.image },
            `${note.group}, ${note.image}`,
            `checks:note:${index}`,
          ),
        ];
      });
      names.append(sentenceWithLinks(LINK_SLOT, items, "; "));
      if (notes.length > NOTE_LISTED) {
        names.append(
          " ",
          t("checks.notesMore", "and {{count}} more", {
            count: String(notes.length - NOTE_LISTED),
          }),
        );
      }
      noteBox.append(title, names);
    }
  }
  paint();
  const stopNavigation = options.navigation?.onChange(paint);
  const stopLocale = onLocaleChange(paint);
  currentUnsubscribeLocale = () => {
    stopNavigation?.();
    stopLocale();
  };
}
