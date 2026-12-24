// The popup that shows the source of states: for each, the lines of the file
// that define it, read only and coloured, with the file's name and the lines
// it stands on (item "see the source"). The reader is asked for at each
// opening, so a new character is read without rebuilding the popup.
import { onLocaleChange, t } from "../i18n/i18n.ts";
import { highlightSource } from "../viewer/source-highlight.ts";
import type { StateMark, StateSourceReader } from "../viewer/state-source.ts";

/** What to open: the lines of a state (with a line to mark) or of an action of the `.air` (with the frame to mark). */
export type SourceRequest =
  | { state: number; mark?: StateMark }
  | { animation: number; frame?: number };

export interface StateSourceDialog {
  element: HTMLElement;
  show(requests: readonly SourceRequest[]): Promise<void>;
  destroy(): void;
}

export function createStateSourceDialog(
  reader: () => StateSourceReader,
): StateSourceDialog {
  const dialog = document.createElement("wuik-dialog");
  dialog.className = "state-source";
  const heading = document.createElement("span");
  heading.slot = "heading";
  const body = document.createElement("div");
  body.className = "state-source__body";
  dialog.append(heading, body);

  let shown: readonly SourceRequest[] = [];

  function numbersOf(requests: readonly SourceRequest[]): number[] {
    return requests.map((request) =>
      "animation" in request ? request.animation : request.state,
    );
  }

  function headingText(): string {
    const numbers = numbersOf(shown);
    if (shown.some((request) => "animation" in request)) {
      return numbers.length === 1
        ? t("stateSource.headingAnimation", "Source of animation {{number}}", {
            number: String(numbers[0]),
          })
        : t(
            "stateSource.headingAnimations",
            "Source of the animations {{numbers}}",
            { numbers: numbers.join(", ") },
          );
    }
    return numbers.length === 1
      ? t("stateSource.headingOne", "Source of state {{states}}", {
          states: String(numbers[0]),
        })
      : t("stateSource.headingMany", "Source of the states {{states}}", {
          states: numbers.join(", "),
        });
  }

  const unsubscribe = onLocaleChange(() => {
    if (shown.length > 0) heading.textContent = headingText();
  });

  return {
    element: dialog,
    destroy: unsubscribe,
    async show(requests) {
      shown = requests;
      heading.textContent = headingText();
      body.replaceChildren();
      const current = reader();
      for (const request of requests) {
        const sources =
          "animation" in request
            ? await current.readAnimation(request.animation, request.frame)
            : await current.read(request.state, request.mark);
        if (sources.length === 0) {
          const none = document.createElement("p");
          none.className = "state-source__none";
          none.textContent =
            "animation" in request
              ? t(
                  "stateSource.noneAnimation",
                  "No file the viewer can read defines animation {{number}}.",
                  { number: String(request.animation) },
                )
              : t(
                  "stateSource.none",
                  "No file the viewer can read defines state {{state}}.",
                  { state: String(request.state) },
                );
          body.appendChild(none);
          continue;
        }
        for (const source of sources) {
          const caption = document.createElement("p");
          caption.className = "state-source__caption";
          caption.textContent =
            source.firstLine === null || source.lastLine === null
              ? source.file
              : t(
                  "stateSource.lines",
                  "{{file}}, lines {{first}} to {{last}}",
                  {
                    file: source.file,
                    first: String(source.firstLine),
                    last: String(source.lastLine),
                  },
                );
          const field = document.createElement(
            "wuik-code-field",
          ) as HTMLElement & {
            highlight?: (text: string) => unknown;
          };
          field.className = "state-source__code";
          field.setAttribute("label", source.file);
          field.setAttribute("readonly", "");
          if (source.firstLine !== null) {
            field.setAttribute("first-line", String(source.firstLine));
          }
          if (source.markedLine !== null) {
            field.setAttribute("marked-line", String(source.markedLine));
          }
          field.setAttribute("value", source.text);
          field.highlight = (text) => highlightSource(text, source.kind);
          body.append(caption, field);
        }
      }
      dialog.toggleAttribute("open", true);
    },
  };
}
