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
import type { CharacterData } from "../wasm/types.ts";
import { type Finding, checkCharacter, isNote } from "./checks.ts";

export interface ChecksSectionOptions {
  navigation?: SectionNavigation;
}

/** The sprites a note lists before saying how many more there are. */
const NOTE_LISTED = 60;

let currentUnsubscribeLocale: (() => void) | undefined;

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
          "checks.stateWithoutAnimation",
          "State {{state}} plays animation {{animation}}, which the .air does not define.",
          { state: LINK_SLOT, animation: String(finding.animation) },
        );
        return sentenceWithLinks(
          sentence,
          stateLinks([finding.state], key),
          ", ",
        );
      }
      case "missing-sprite":
        return sentenceWithLinks(
          t(
            "checks.missingSprite",
            "Sprite {{group}}, {{image}} is not in the sprite sheet: the select screen reads it.",
            { group: String(finding.group), image: String(finding.image) },
          ),
          [],
          "",
        );
      case "frames-without-sprite": {
        const names = finding.sprites
          .slice(0, 3)
          .map(([group, image]) => `${group}, ${image}`)
          .join("; ");
        const sentence =
          finding.sprites.length === 1
            ? t(
                "checks.framesWithoutSpriteOne",
                "Animation {{animation}} names a sprite the sprite sheet lacks: {{sprites}}.",
                { animation: LINK_SLOT, sprites: names },
              )
            : t(
                "checks.framesWithoutSprite",
                "Animation {{animation}} names {{count}} sprites the sprite sheet lacks, such as {{sprites}}.",
                {
                  animation: LINK_SLOT,
                  count: String(finding.sprites.length),
                  sprites: names,
                },
              );
        return sentenceWithLinks(
          sentence,
          [
            link(
              { section: "animation", number: finding.animation },
              String(finding.animation),
              `checks:${key}`,
            ),
          ],
          ", ",
        );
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
        return sentenceWithLinks(sentence, stateLinks(finding.from, key), ", ");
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
