// The switch that makes a move or an animation play its sounds (item 034):
// off to begin with, since a sound that starts by itself is a surprise, and a
// note, said once while it is on, of the sounds the data cannot place.
import { onLocaleChange, t } from "../i18n/i18n.ts";

export interface SoundsSwitch {
  element: HTMLElement;
  isOn(): boolean;
  onChange(listener: (on: boolean) => void): void;
  /** How many PlaySnd of what is shown cannot be told from the data. */
  setUndecided(count: number): void;
  /** Whether the character has sounds at all: the switch is hidden when it has none. */
  setAvailable(available: boolean): void;
  destroy(): void;
}

export function createSoundsSwitch(): SoundsSwitch {
  const element = document.createElement("div");
  element.className = "sounds-switch";
  const toggle = document.createElement("wuik-switch");
  toggle.className = "sounds-switch__toggle";
  const note = document.createElement("p");
  note.className = "sounds-switch__note";
  note.hidden = true;
  element.append(toggle, note);

  let on = false;
  let undecided = 0;
  const listeners: Array<(on: boolean) => void> = [];

  function paint(): void {
    toggle.setAttribute("label", t("soundsSwitch.label", "Play its sounds"));
    note.hidden = !on || undecided === 0;
    if (undecided === 1) {
      note.textContent = t(
        "soundsSwitch.noteOne",
        "{{count}} sound depends on a condition or an expression, and is not played.",
        { count: "1" },
      );
    } else {
      note.textContent = t(
        "soundsSwitch.noteMany",
        "{{count}} sounds depend on a condition or an expression, and are not played.",
        { count: String(undecided) },
      );
    }
  }

  toggle.addEventListener("wuik-change", (event) => {
    on = (event as CustomEvent<{ checked: boolean }>).detail.checked;
    paint();
    for (const listener of listeners) listener(on);
  });
  paint();
  const stopLocale = onLocaleChange(paint);

  return {
    element,
    isOn: () => on,
    onChange(listener) {
      listeners.push(listener);
    },
    setUndecided(count) {
      undecided = count;
      paint();
    },
    setAvailable(available) {
      element.hidden = !available;
    },
    destroy: stopLocale,
  };
}
