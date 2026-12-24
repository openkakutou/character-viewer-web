// A section opens with a title on one line, its explanation behind a "?" (the
// kit's help hint, slot `help` of `<wuik-section-header>`) instead of a second
// line under it: the line it frees goes to the picture (item 034).
import { t } from "../i18n/i18n.ts";

export function setSectionHeader(
  header: HTMLElement,
  heading: string,
  explanation: string,
): void {
  header.setAttribute("heading", heading);
  header.removeAttribute("description");
  let hint = header.querySelector<HTMLElement>('wuik-help-hint[slot="help"]');
  if (hint === null) {
    hint = document.createElement("wuik-help-hint");
    hint.slot = "help";
    header.appendChild(hint);
  }
  hint.setAttribute(
    "label",
    t("shell.sectionHelp", "About {{section}}", { section: heading }),
  );
  hint.textContent = explanation;
}
