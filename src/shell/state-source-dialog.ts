// The popup that shows the source of states: for each, the lines of the file
// that define it, read only and coloured, with the file's name and the lines
// it stands on (item "see the source"). The reader is asked for at each
// opening, so a new character is read without rebuilding the popup.
import { onLocaleChange, t } from "../i18n/i18n.ts";
import { highlightSource } from "../viewer/source-highlight.ts";
import type { StateSourceReader } from "../viewer/state-source.ts";

export interface StateSourceDialog {
  element: HTMLElement;
  show(states: readonly number[]): Promise<void>;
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

  let shown: readonly number[] = [];

  function headingText(): string {
    return shown.length === 1
      ? t("stateSource.headingOne", "Source of state {{states}}", {
          states: String(shown[0]),
        })
      : t("stateSource.headingMany", "Source of the states {{states}}", {
          states: shown.join(", "),
        });
  }

  const unsubscribe = onLocaleChange(() => {
    if (shown.length > 0) heading.textContent = headingText();
  });

  return {
    element: dialog,
    destroy: unsubscribe,
    async show(states) {
      shown = states;
      heading.textContent = headingText();
      body.replaceChildren();
      const current = reader();
      for (const state of states) {
        const sources = await current.read(state);
        if (sources.length === 0) {
          const none = document.createElement("p");
          none.className = "state-source__none";
          none.textContent = t(
            "stateSource.none",
            "No file the viewer can read defines state {{state}}.",
            { state: String(state) },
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
          field.setAttribute("value", source.text);
          field.highlight = (text) => highlightSource(text, source.kind);
          body.append(caption, field);
        }
      }
      dialog.toggleAttribute("open", true);
    },
  };
}
