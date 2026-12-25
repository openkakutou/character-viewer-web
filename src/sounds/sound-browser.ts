import { attachListNavigation } from "@openkakutou/web-ui-kit";
import { onLocaleChange, t } from "../i18n/i18n.ts";
import { resolveReferencedFile } from "../input/character-file-input.ts";
import type { GatheredFile } from "../input/folder-entries.ts";
import {
  LINK_SLOT,
  type SectionNavigation,
  createLink,
  sentenceWithLinks,
} from "../shell/navigation.ts";
// The Sounds section (backlog item 024): the sounds of the character's `.snd`
// by group and number, each with its format and length, played and stopped one
// at a time, at a volume kept from one visit to the next; those that cannot be
// decoded listed with the reason; and, for each, the states whose `PlaySnd`
// names it. After character-editor's sound browser (its item 017), read only.
//
// A `.snd` can weigh over 100 MB, so nothing of it is decoded to list it:
// `snd-file.ts` reads the table and the header of each sound's audio, the rows
// of a group are made when the group opens, and a sound is decoded, by snd's
// own WASM build (`sound-decoder.ts`), when it is played.
import { setSectionHeader } from "../shell/section-header.ts";
import type { CharacterData } from "../wasm/types.ts";
import { readFileChunked } from "./read-file-chunked.ts";
import {
  type SndEntry,
  type SoundFormat,
  type SoundListing,
  inspectSound,
  parseSndTable,
} from "./snd-file.ts";
import {
  type DecodedSound,
  type SoundDecoderOptions,
  decodeSound,
  warmUpSoundDecoder,
} from "./sound-decoder.ts";
import { soundKey, soundReferences } from "./sound-references.ts";

/** The key the volume is remembered under, as a whole number from 0 to 100. */
export const VOLUME_STORAGE_KEY = "character-viewer-web-sound-volume";
const DEFAULT_VOLUME = 80;

/** A search opens the groups that match until this many rows show; the others stay one click away. */
const SEARCH_ROWS_OPENED = 100;
/** The states a line names one by one: the others are counted. */
const STATES_SHOWN = 3;
/** A row names this many states; more are counted, and named in its tooltip and the detail. */
const ROW_STATES_SHOWN = 2;
const STATES_SHOWN_IN_DETAIL = 12;

type DecodedAudio = Extract<DecodedSound, { ok: true }>;

/** Plays one sound at a time. Injectable: jsdom has no Web Audio. */
export interface SoundPlayer {
  /** Starts `sound` at `volume` (0 to 1), after stopping what plays; calls `onEnded` when it finishes by itself. */
  play(sound: DecodedAudio, volume: number, onEnded: () => void): void;
  /** Stops what plays, without calling its `onEnded`. */
  stop(): void;
  /** Changes the volume of what plays and of what plays next. */
  setVolume(volume: number): void;
}

/**
 * The real player: one `AudioContext`, made at the first sound (browsers only
 * start one from a user gesture, and `play` is only called from a click), a
 * gain node for the volume and one buffer source a sound.
 */
export function createWebAudioPlayer(): SoundPlayer {
  let context: AudioContext | undefined;
  let gain: GainNode | undefined;
  let current: AudioBufferSourceNode | undefined;
  let volume = 1;

  function stop(): void {
    const source = current;
    if (source === undefined) return;
    current = undefined;
    source.onended = null;
    try {
      source.stop();
    } catch {
      // Already stopped.
    }
  }

  return {
    play(sound, level, onEnded) {
      stop();
      volume = level;
      context ??= new AudioContext();
      if (gain === undefined) {
        gain = context.createGain();
        gain.connect(context.destination);
      }
      gain.gain.value = volume;
      const frames = Math.floor(sound.pcm.length / sound.channels);
      const buffer = context.createBuffer(
        sound.channels,
        frames,
        sound.sampleRate,
      );
      for (let channel = 0; channel < sound.channels; channel += 1) {
        const data = buffer.getChannelData(channel);
        for (let frame = 0; frame < frames; frame += 1) {
          data[frame] =
            (sound.pcm[frame * sound.channels + channel] ?? 0) / 32768;
        }
      }
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(gain);
      source.onended = () => {
        if (current !== source) return;
        current = undefined;
        onEnded();
      };
      current = source;
      void context.resume();
      source.start();
    },
    stop,
    setVolume(level) {
      volume = level;
      if (gain !== undefined) gain.gain.value = volume;
    },
  };
}

export interface SoundBrowserOptions {
  /** How a name in this section opens what it names in another; absent, the names stay plain text. */
  navigation?: SectionNavigation;
  /**
   * Whether the controllers of the states are read, so that "played by" can be
   * said. A character loaded without them says nothing of it until
   * `statesRead()`. Defaults to true.
   */
  statesRead?: boolean;
  /** Called once the sounds are listed: they can be opened from other sections from then on. */
  onListed?: () => void;
  /** Reads a File's bytes. Defaults to a read in pieces (`readFileChunked`); injectable for testing. */
  readFileBytes?: (
    file: File,
    onProgress?: (done: number, total: number) => void,
  ) => Promise<Uint8Array>;
  /** Decodes one sound. Defaults to snd's WASM build; injectable for testing. */
  decode?: (bytes: Uint8Array, entry: SndEntry) => Promise<DecodedSound>;
  /** Forwarded to the default decoder. */
  soundDecoderOptions?: SoundDecoderOptions;
  /** Called once the sounds are listed, to load the decoder before the first click. Defaults to snd's module; tests inject a spy. */
  warmUp?: () => void;
  /** Defaults to the real Web Audio player; tests inject a fake. */
  createPlayer?: () => SoundPlayer;
}

export interface SoundBrowserHandle {
  /** Whether the `.snd` holds this sound (false until it is listed). */
  hasSound(group: number, sample: number): boolean;
  /** Whether the `.snd` is listed and holds any sound. */
  hasSounds(): boolean;
  /**
   * Chooses a sound named in another section and puts it in sight, without
   * playing it. Asked before the list is there, it is chosen as soon as it is
   * and this says false.
   */
  showSound(group: number, sample: number): boolean;
  /** Plays a sound of the character as an effect, at the section's volume, apart from the sound being browsed; one at a time. A sound the file lacks is ignored. */
  playEffect(group: number, sample: number): void;
  /** Stops what plays: the section was left. */
  pause(): void;
  /** The section is opened: loads the decoder now, so that the first click does not wait for it. */
  prepare(): void;
  /** What the `.snd` holds and which of it cannot be decoded, once the file has been read (Checks reads it). */
  listing(): Promise<SoundListing>;
  /** The controllers of the character's states have been read: says which states play each sound. */
  statesRead(): void;
}

const noopHandle: SoundBrowserHandle = {
  pause() {},
  hasSound: () => false,
  hasSounds: () => false,
  showSound: () => false,
  playEffect() {},
  prepare() {},
  statesRead() {},
  listing: () => Promise.resolve({ status: "unavailable" }),
};

/** Same "torn down at the top of every call" shape as every other screen. */
let currentTeardown: (() => void) | undefined;

interface SoundItem {
  entry: SndEntry;
  key: string;
  inspection: ReturnType<typeof inspectSound>;
  /** Why the sound cannot be decoded, as far as it is known. */
  reason: string | undefined;
  states: number[];
  group: number;
  matched: boolean;
  words: string[];
  row: HTMLElement | null;
  secondary: HTMLElement | null;
}

interface GroupView {
  group: number;
  wrapper: HTMLElement;
  toggle: HTMLElement;
  labelSpan: HTMLElement;
  countSpan: HTMLElement;
  items: HTMLElement;
  sounds: SoundItem[];
}

function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function wordsOfText(text: string): string[] {
  return fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "");
}

function readVolume(): number {
  try {
    const stored = window.localStorage.getItem(VOLUME_STORAGE_KEY);
    if (stored === null || !/^\d+$/.test(stored)) return DEFAULT_VOLUME;
    const value = Number(stored);
    return value <= 100 ? value : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}

function writeVolume(value: number): void {
  try {
    window.localStorage.setItem(VOLUME_STORAGE_KEY, String(value));
  } catch {
    // Storage blocked: the volume is simply not remembered.
  }
}

function keyText(item: SoundItem): string {
  return `${item.entry.group}, ${item.entry.sample}`;
}

function formatText(format: SoundFormat): string {
  let channels: string;
  if (format.channels === 1) {
    channels = t("soundBrowser.mono", "mono");
  } else if (format.channels === 2) {
    channels = t("soundBrowser.stereo", "stereo");
  } else {
    channels = t("soundBrowser.channelsMany", "{{count}} channels", {
      count: String(format.channels),
    });
  }
  const seconds = (format.frames / format.sampleRate).toFixed(2);
  return t(
    "soundBrowser.format",
    "{{rate}} Hz, {{channels}}, {{bits}}-bit, {{seconds}} s",
    {
      rate: String(format.sampleRate),
      channels,
      bits: String(format.bitsPerSample),
      seconds,
    },
  );
}

function statesLine(states: readonly number[], shownMax: number): string {
  const shown = states.slice(0, shownMax).join(", ");
  if (states.length > shownMax) {
    return t(
      "soundBrowser.statesMore",
      "States {{states}} and {{count}} more",
      {
        states: shown,
        count: String(states.length - shownMax),
      },
    );
  }
  if (states.length === 1) {
    return t("soundBrowser.stateOne", "State {{states}}", { states: shown });
  }
  return t("soundBrowser.statesMany", "States {{states}}", { states: shown });
}

/** The sentence that says who plays a sound, with `LINK_SLOT` where the states go. */
function playedBySentence(states: readonly number[]): string {
  if (states.length === 1) {
    return t("soundBrowser.playedByOne", "Played by state {{states}}.", {
      states: LINK_SLOT,
    });
  }
  return t("soundBrowser.playedByMany", "Played by states {{states}}.", {
    states: LINK_SLOT,
  });
}

function playedByText(states: readonly number[]): string {
  if (states.length === 0) {
    return t(
      "soundBrowser.playedByNone",
      "No state of this character plays this sound.",
    );
  }
  const shown = states.slice(0, STATES_SHOWN_IN_DETAIL).join(", ");
  if (states.length > STATES_SHOWN_IN_DETAIL) {
    return t(
      "soundBrowser.playedByMore",
      "Played by states {{states}} and {{count}} more.",
      { states: shown, count: String(states.length - STATES_SHOWN_IN_DETAIL) },
    );
  }
  if (states.length === 1) {
    return t("soundBrowser.playedByOne", "Played by state {{states}}.", {
      states: shown,
    });
  }
  return t("soundBrowser.playedByMany", "Played by states {{states}}.", {
    states: shown,
  });
}

export function renderSoundBrowser(
  root: HTMLElement,
  character: CharacterData | null,
  folderFiles: readonly GatheredFile[],
  options: SoundBrowserOptions = {},
): SoundBrowserHandle {
  currentTeardown?.();
  currentTeardown = undefined;
  root.replaceChildren();
  if (character === null) return noopHandle;
  const data: CharacterData = character;

  const readFileBytes =
    options.readFileBytes ??
    ((file: File, onProgress?: (done: number, total: number) => void) =>
      readFileChunked(file, undefined, onProgress));
  const decode =
    options.decode ??
    ((bytes: Uint8Array, entry: SndEntry) =>
      decodeSound(bytes, entry, options.soundDecoderOptions));
  const player = (options.createPlayer ?? createWebAudioPlayer)();
  let statesKnown = options.statesRead ?? true;
  let references = soundReferences(data.stateDefs);

  const panel = document.createElement("div");
  panel.className = "sound-browser";
  const header = document.createElement("wuik-section-header");
  header.className = "sound-browser__header";
  panel.appendChild(header);

  const body = document.createElement("div");
  body.className = "sound-browser__body";
  const browser = document.createElement("div");
  browser.className = "sound-browser__browser";

  const search = document.createElement("wuik-text-input");
  search.className = "sound-browser__search";
  search.setAttribute("type", "search");
  const count = document.createElement("p");
  count.className = "sound-browser__count";
  count.setAttribute("role", "status");
  const notice = document.createElement("wuik-empty-state");
  notice.className = "sound-browser__notice";
  const reading = document.createElement("div");
  reading.className = "sound-browser__reading";
  reading.setAttribute("role", "status");
  reading.hidden = true;
  const readingText = document.createElement("span");
  const readingBar = document.createElement("wuik-progress");
  // Named before the file is: kept in step by `paintAll`.
  readingBar.setAttribute(
    "label",
    t("soundBrowser.readingGeneric", "Reading the sound file"),
  );
  reading.append(readingText, readingBar);
  const groupsRoot = document.createElement("div");
  groupsRoot.className = "sound-browser__groups";
  groupsRoot.setAttribute("role", "group");
  const emptySearch = document.createElement("p");
  emptySearch.className = "sound-browser__empty-search";
  emptySearch.hidden = true;
  browser.append(search, count, notice, reading, groupsRoot, emptySearch);

  const preview = document.createElement("wuik-panel");
  preview.className = "sound-browser__preview";
  const detailName = document.createElement("h3");
  detailName.className = "sound-browser__detail-name";
  const format = document.createElement("p");
  format.className = "sound-browser__format";
  const playedBy = document.createElement("p");
  playedBy.className = "sound-browser__played-by";
  const controls = document.createElement("div");
  controls.className = "sound-browser__controls";
  const playButton = document.createElement("wuik-button");
  playButton.className = "sound-browser__play";
  // Named before it is in the page: the kit warns of a button with no label.
  playButton.textContent = t("soundBrowser.play", "Play");
  const volumeSlider = document.createElement("wuik-slider");
  volumeSlider.className = "sound-browser__volume";
  volumeSlider.setAttribute("min", "0");
  volumeSlider.setAttribute("max", "100");
  volumeSlider.setAttribute("step", "5");
  controls.append(playButton, volumeSlider);
  const status = document.createElement("p");
  status.className = "sound-browser__status";
  status.setAttribute("role", "status");
  preview.append(detailName, format, playedBy, controls, status);
  body.append(browser, preview);
  panel.appendChild(body);
  root.appendChild(panel);

  // ---- State

  let bytes: Uint8Array | null = null;
  const groups: GroupView[] = [];
  const items: SoundItem[] = [];
  let sndFileName = "";
  let settleListing: (listing: SoundListing) => void = () => undefined;
  const listing = new Promise<SoundListing>((resolve) => {
    settleListing = resolve;
  });
  let loadFailure: {
    kind: "missing" | "ambiguous" | "unreadable" | "invalid" | "empty" | "none";
    text: string;
  } | null = null;
  let isReading = false;
  let query = "";
  let selected: SoundItem | null = null;
  let playing: SoundItem | null = null;
  let statusKind: "none" | "decoding" | "playing" | "error" = "none";
  let statusError = "";
  let volume = readVolume();
  let playToken = 0;
  const decoded = new Map<string, DecodedAudio>();
  const openWhenBrowsing = new Set<number>();
  const openBySearch = new Set<number>();
  const manual = new Map<number, boolean>();
  let tornDown = false;

  volumeSlider.setAttribute("value", String(volume));
  player.setVolume(volume / 100);

  function isSearching(): boolean {
    return query.trim() !== "";
  }

  // ---- Texts

  function reasonOf(item: SoundItem): string | undefined {
    return item.reason;
  }

  /** The line under a row's name; `full` names the states one by one, the row itself counts them past two. */
  function secondaryText(item: SoundItem, full: boolean): string {
    const parts: string[] = [];
    const reason = reasonOf(item);
    if (reason !== undefined) {
      parts.push(reason);
    } else if (item.inspection.ok) {
      parts.push(formatText(item.inspection.format));
    }
    if (!statesKnown) {
      // Not said: the states are not read, which is not that none plays it.
    } else if (item.states.length > ROW_STATES_SHOWN && !full) {
      parts.push(
        t("soundBrowser.statesCount", "{{count}} states", {
          count: String(item.states.length),
        }),
      );
    } else if (item.states.length > 0) {
      parts.push(statesLine(item.states, STATES_SHOWN));
    } else {
      parts.push(t("soundBrowser.noStateShort", "No state plays it"));
    }
    return parts.join(" · ");
  }

  function wordsOf(item: SoundItem): string[] {
    const words = [String(item.entry.group), String(item.entry.sample)];
    if (!statesKnown) {
      // Nothing to search by before the states are read.
    } else if (item.states.length > 0) {
      words.push(...wordsOfText(t("soundBrowser.stateWord", "state")));
      words.push(...item.states.map(String));
    } else {
      words.push(...wordsOfText(t("soundBrowser.unusedWord", "unused")));
    }
    const reason = reasonOf(item);
    if (reason !== undefined) {
      words.push(
        ...wordsOfText(t("soundBrowser.undecodableWord", "undecodable")),
      );
      words.push(...wordsOfText(reason));
    }
    return words;
  }

  function paintRow(item: SoundItem): void {
    if (item.row === null || item.secondary === null) return;
    item.secondary.textContent = secondaryText(item, false);
    item.row.classList.toggle(
      "sound-browser__sound--undecodable",
      reasonOf(item) !== undefined,
    );
  }

  function paintStatic(): void {
    setSectionHeader(
      header,
      t("soundBrowser.heading", "Sounds"),
      t(
        "soundBrowser.description",
        "The sounds of the character, by group and number: play one, stop it with Escape. The states that play each are listed.",
      ),
    );
    search.setAttribute("label", t("soundBrowser.searchLabel", "Find a sound"));
    search.setAttribute(
      "placeholder",
      t("soundBrowser.searchPlaceholder", "Group, sample or state"),
    );
    groupsRoot.setAttribute(
      "aria-label",
      t("soundBrowser.listLabel", "Sounds by group"),
    );
    volumeSlider.setAttribute("label", t("soundBrowser.volumeLabel", "Volume"));
    playButton.textContent =
      playing === null
        ? t("soundBrowser.play", "Play")
        : t("soundBrowser.stop", "Stop");
  }

  function noticeFor(): string {
    if (loadFailure === null) return "";
    switch (loadFailure.kind) {
      case "none":
        return t("soundBrowser.noFile", "This character has no sound file.");
      case "missing":
        return t(
          "soundBrowser.fileMissing",
          "The sound file {{file}} is not in the folder.",
          { file: sndFileName },
        );
      case "ambiguous":
        return t(
          "soundBrowser.fileAmbiguous",
          "{{count}} files are named {{file}}, so none was read: {{paths}}.",
          {
            file: sndFileName,
            count: loadFailure.text.split("|")[0] ?? "2",
            paths: loadFailure.text.split("|")[1] ?? "",
          },
        );
      case "unreadable":
      case "invalid":
        return t(
          "soundBrowser.fileUnreadable",
          "The sound file {{file}} could not be read: {{error}}",
          { file: sndFileName, error: loadFailure.text },
        );
      case "empty":
        return t("soundBrowser.fileEmpty", "{{file}} holds no sound.", {
          file: sndFileName,
        });
    }
  }

  function paintCount(): void {
    const total = items.length;
    const problems = items.filter(
      (item) => reasonOf(item) !== undefined,
    ).length;
    if (total === 0) {
      count.textContent = "";
    } else if (isSearching()) {
      const shown = items.filter((item) => item.matched).length;
      count.textContent = t(
        "soundBrowser.countFiltered",
        "Sounds: {{shown}} of {{total}}",
        { shown: String(shown), total: String(total) },
      );
    } else if (problems > 0) {
      count.textContent = t(
        "soundBrowser.countWithProblems",
        "Sounds: {{total}}, {{count}} cannot be decoded",
        { total: String(total), count: String(problems) },
      );
    } else {
      count.textContent = t("soundBrowser.count", "Sounds: {{total}}", {
        total: String(total),
      });
    }
    const anyMatch = items.some((item) => item.matched);
    emptySearch.hidden = !(isSearching() && !anyMatch && total > 0);
    emptySearch.textContent = t(
      "soundBrowser.emptySearch",
      "No sound matches \u201C{{query}}\u201D.",
      { query: query.trim() },
    );
  }

  function paintDetail(): void {
    if (selected === null) {
      detailName.textContent = t(
        "soundBrowser.nothingSelected",
        "Select a sound to play it.",
      );
      format.textContent = "";
      playedBy.textContent = "";
      playButton.toggleAttribute("disabled", true);
      return;
    }
    playButton.toggleAttribute("disabled", false);
    detailName.textContent = t("soundBrowser.soundName", "Sound {{key}}", {
      key: keyText(selected),
    });
    const reason = reasonOf(selected);
    if (reason !== undefined) {
      format.textContent = reason;
    } else if (selected.inspection.ok) {
      format.textContent = formatText(selected.inspection.format);
    }
    if (statesKnown) paintPlayedBy(selected.states);
    else playedBy.textContent = "";
  }

  /** "Played by states 200, 400.", each state a link to the Commands section when a file defines it. */
  function paintPlayedBy(states: readonly number[]): void {
    playedBy.replaceChildren();
    if (states.length === 0 || states.length > STATES_SHOWN_IN_DETAIL) {
      playedBy.textContent = playedByText(states);
      return;
    }
    const names = states.map((state) =>
      createLink(
        options.navigation,
        { section: "commands", state },
        String(state),
        `sounds:state:${state}`,
      ),
    );
    playedBy.append(sentenceWithLinks(playedBySentence(states), names, ", "));
  }

  function paintStatus(): void {
    switch (statusKind) {
      case "none":
        status.textContent = "";
        break;
      case "decoding":
        status.textContent = t("soundBrowser.decoding", "Decoding…");
        break;
      case "playing":
        status.textContent = t("soundBrowser.playing", "Playing {{key}}", {
          key: selected === null ? "" : keyText(selected),
        });
        break;
      case "error":
        status.textContent = t(
          "soundBrowser.cannotPlay",
          "{{key}} cannot be played: {{error}}",
          {
            key: selected === null ? "" : keyText(selected),
            error: statusError,
          },
        );
        break;
    }
    status.classList.toggle(
      "sound-browser__status--error",
      statusKind === "error",
    );
  }

  function paintSelection(): void {
    for (const item of items) {
      if (item.row === null) continue;
      const isSelected = item === selected;
      item.row.toggleAttribute("selected", isSelected);
    }
  }

  // ---- Groups

  function groupLabel(group: GroupView): string {
    return t("soundBrowser.group", "Group {{group}}", {
      group: String(group.group),
    });
  }

  function matchedIn(group: GroupView): number {
    return group.sounds.filter((item) => item.matched).length;
  }

  function isOpen(group: GroupView): boolean {
    if (!isSearching()) return openWhenBrowsing.has(group.group);
    const chosen = manual.get(group.group);
    if (chosen !== undefined) return chosen;
    return openBySearch.has(group.group);
  }

  function ensureRows(group: GroupView): void {
    if (group.items.childElementCount > 0 || group.sounds.length === 0) return;
    for (const item of group.sounds) {
      const row = document.createElement("wuik-list-row");
      row.setAttribute("truncate", "");
      row.className = "sound-browser__sound";
      row.dataset.group = String(item.entry.group);
      row.dataset.sample = String(item.entry.sample);
      const name = document.createElement("span");
      name.className = "sound-browser__sound-key";
      name.textContent = keyText(item);
      const secondary = document.createElement("span");
      secondary.slot = "secondary";
      secondary.className = "sound-browser__sound-detail";
      row.append(name, secondary);
      item.row = row;
      item.secondary = secondary;
      row.addEventListener("click", () => void play(item));
      group.items.appendChild(row);
      paintRow(item);
      row.toggleAttribute("selected", item === selected);
    }
  }

  function paintGroups(): void {
    const searching = isSearching();
    for (const group of groups) {
      const matches = matchedIn(group);
      const open = isOpen(group);
      group.wrapper.hidden = searching && matches === 0;
      group.items.hidden = !open;
      group.toggle.toggleAttribute("expanded", open);
      group.labelSpan.textContent = groupLabel(group);
      group.countSpan.textContent = `(${searching ? matches : group.sounds.length})`;
      if (open) {
        ensureRows(group);
        for (const item of group.sounds) {
          if (item.row === null) continue;
          const hidden = !item.matched;
          if (item.row.hidden !== hidden) item.row.hidden = hidden;
        }
      }
    }
  }

  function toggleGroup(group: GroupView): void {
    const nowOpen = !isOpen(group);
    if (isSearching()) {
      manual.set(group.group, nowOpen);
    } else if (nowOpen) {
      openWhenBrowsing.add(group.group);
    } else {
      openWhenBrowsing.delete(group.group);
    }
    paintGroups();
  }

  function chooseGroupsOpenedBySearch(): void {
    openBySearch.clear();
    let rowsOpened = 0;
    for (const group of groups) {
      if (rowsOpened >= SEARCH_ROWS_OPENED) return;
      const matches = matchedIn(group);
      if (matches === 0) continue;
      openBySearch.add(group.group);
      rowsOpened += matches;
    }
  }

  function filter(): void {
    const typed = wordsOfText(query);
    for (const item of items) {
      item.matched = typed.every((word) =>
        item.words.some((candidate) => candidate.startsWith(word)),
      );
    }
    chooseGroupsOpenedBySearch();
    paintGroups();
    paintCount();
  }

  // ---- Playing

  function stopPlayback(): void {
    playToken += 1;
    player.stop();
    playing = null;
    statusKind = "none";
    paintStatic();
    paintStatus();
  }

  async function play(item: SoundItem): Promise<void> {
    playToken += 1;
    const token = playToken;
    player.stop();
    playing = null;
    selected = item;
    paintSelection();
    paintDetail();
    paintStatic();
    if (bytes === null) return;

    let audio = decoded.get(item.key);
    if (audio === undefined) {
      statusKind = "decoding";
      paintStatus();
      const result = await decode(bytes, item.entry);
      if (token !== playToken || tornDown) return;
      if (!result.ok) {
        item.reason = result.error;
        item.words = wordsOf(item);
        paintRow(item);
        statusKind = "error";
        statusError = result.error;
        paintDetail();
        paintStatus();
        return;
      }
      decoded.set(item.key, result);
      audio = result;
    }
    // snd has the last word: a sound the list flagged but snd decodes plays.
    if (item.reason !== undefined) {
      item.reason = undefined;
      item.words = wordsOf(item);
      paintRow(item);
      paintDetail();
      paintCount();
    }
    playing = item;
    statusKind = "playing";
    player.play(audio, volume / 100, () => {
      if (playing !== item) return;
      playing = null;
      statusKind = "none";
      paintStatic();
      paintStatus();
    });
    paintStatic();
    paintStatus();
  }

  playButton.addEventListener("click", () => {
    if (playing !== null) {
      stopPlayback();
      return;
    }
    if (selected !== null) void play(selected);
  });

  volumeSlider.addEventListener("wuik-input", (event) => {
    const value = (event as CustomEvent<{ value: number }>).detail.value;
    volume = Math.min(100, Math.max(0, Math.round(value)));
    player.setVolume(volume / 100);
    writeVolume(volume);
  });

  panel.addEventListener("keydown", (event) => {
    if ((event as KeyboardEvent).key === "Escape") stopPlayback();
  });

  search.addEventListener("wuik-input", (event) => {
    query = (event as CustomEvent<{ value: string }>).detail.value;
    manual.clear();
    filter();
  });

  search.addEventListener("keydown", (event) => {
    const key = (event as KeyboardEvent).key;
    if (key !== "Enter" && key !== "ArrowDown") return;
    const first = firstShown();
    if (first === null) return;
    event.preventDefault();
    if (key === "Enter") {
      void play(first);
    } else {
      first.row?.focus();
    }
  });

  function firstShown(): SoundItem | null {
    for (const group of groups) {
      if (group.wrapper.hidden || group.items.hidden) continue;
      const found = group.sounds.find(
        (item) => item.matched && item.row !== null,
      );
      if (found !== undefined) return found;
    }
    return null;
  }

  const detachNavigation = attachListNavigation(groupsRoot, {
    preferredRow: () => selected?.row ?? null,
  });

  // ---- Played for another section

  let effectPlayer: SoundPlayer | undefined;

  function playEffect(group: number, sample: number): void {
    const item = findItem(group, sample);
    if (item === undefined || bytes === null) return;
    void (async () => {
      let audio = decoded.get(item.key);
      if (audio === undefined) {
        const result = await decode(bytes as Uint8Array, item.entry);
        if (!result.ok || tornDown) return;
        decoded.set(item.key, result);
        audio = result;
      }
      effectPlayer ??= (options.createPlayer ?? createWebAudioPlayer)();
      effectPlayer.play(audio, volume / 100, () => undefined);
    })();
  }

  // ---- Shown from another section

  let pendingShow: { group: number; sample: number } | null = null;

  function findItem(group: number, sample: number): SoundItem | undefined {
    return items.find(
      (item) => item.entry.group === group && item.entry.sample === sample,
    );
  }

  function showSound(group: number, sample: number): boolean {
    if (bytes === null) {
      pendingShow = { group, sample };
      return false;
    }
    const item = findItem(group, sample);
    if (item === undefined) return false;
    if (isSearching() && !item.matched) {
      query = "";
      search.setAttribute("value", "");
      manual.clear();
      filter();
    }
    if (playing !== null && playing !== item) stopPlayback();
    openWhenBrowsing.add(item.group);
    paintGroups();
    selected = item;
    paintSelection();
    paintDetail();
    item.row?.scrollIntoView?.({ block: "nearest" });
    item.row?.focus();
    return true;
  }

  // ---- Reading the file

  function buildList(
    table: SndEntry[],
    version: 1 | 2,
    fileBytes: Uint8Array,
  ): void {
    const byGroup = new Map<number, SoundItem[]>();
    for (const entry of table) {
      const inspection = inspectSound(fileBytes, entry, version);
      const key = soundKey(entry.group, entry.sample);
      const item: SoundItem = {
        entry,
        key,
        inspection,
        reason: inspection.ok ? undefined : inspection.error,
        states: references.playedBy.get(key) ?? [],
        group: entry.group,
        matched: true,
        words: [],
        row: null,
        secondary: null,
      };
      item.words = wordsOf(item);
      items.push(item);
      const list = byGroup.get(entry.group) ?? [];
      list.push(item);
      byGroup.set(entry.group, list);
    }
    const numbers = [...byGroup.keys()].sort((a, b) => a - b);
    for (const number of numbers) {
      const sounds = (byGroup.get(number) ?? []).sort(
        (a, b) => a.entry.sample - b.entry.sample,
      );
      const wrapper = document.createElement("div");
      wrapper.className = "sound-browser__group";
      const toggle = document.createElement("wuik-list-row");
      toggle.className = "sound-browser__group-toggle";
      toggle.setAttribute("expandable", "");
      toggle.setAttribute("heading-level", "3");
      const labelSpan = document.createElement("span");
      const countSpan = document.createElement("span");
      countSpan.className = "sound-browser__group-count";
      toggle.append(labelSpan, " ", countSpan);
      const itemsElement = document.createElement("div");
      itemsElement.className = "sound-browser__group-items";
      wrapper.append(toggle, itemsElement);
      groupsRoot.appendChild(wrapper);
      const view: GroupView = {
        group: number,
        wrapper,
        toggle,
        labelSpan,
        countSpan,
        items: itemsElement,
        sounds,
      };
      toggle.dataset.typeahead = String(number);
      toggle.addEventListener("click", () => toggleGroup(view));
      groups.push(view);
    }
    const first = groups[0];
    if (first !== undefined) openWhenBrowsing.add(first.group);
  }

  async function start(): Promise<void> {
    const named = data.soundFile.trim();
    if (named === "") {
      loadFailure = { kind: "none", text: "" };
      settleListing({ status: "unavailable" });
      return;
    }
    sndFileName =
      named
        .split(/[/\\]/)
        .filter((s) => s !== "")
        .at(-1) ?? named;
    const resolution = resolveReferencedFile(named, folderFiles);
    if (resolution.status === "ambiguous") {
      loadFailure = {
        kind: "ambiguous",
        text: `${resolution.candidates.length}|${resolution.candidates.map((c) => c.relativePath).join(", ")}`,
      };
      settleListing({ status: "unavailable" });
      return;
    }
    if (resolution.status !== "success") {
      loadFailure = { kind: "missing", text: "" };
      settleListing({ status: "unavailable" });
      return;
    }
    isReading = true;
    paintAll();
    let fileBytes: Uint8Array;
    try {
      fileBytes = await readFileBytes(resolution.entry.file, (done, total) => {
        readingBar.setAttribute("max", String(total));
        readingBar.setAttribute("value", String(done));
        readingBar.setAttribute(
          "value-text",
          `${Math.round((done / total) * 100)} %`,
        );
      });
    } catch (err) {
      isReading = false;
      if (tornDown) return;
      loadFailure = {
        kind: "unreadable",
        text: err instanceof Error ? err.message : String(err),
      };
      settleListing({ status: "unavailable" });
      return;
    }
    isReading = false;
    if (tornDown) return;
    const table = parseSndTable(fileBytes);
    if (!table.ok) {
      loadFailure = { kind: "invalid", text: table.error };
      settleListing({ status: "unavailable" });
      return;
    }
    if (table.entries.length === 0) {
      loadFailure = { kind: "empty", text: "" };
      settleListing({ status: "unavailable" });
      return;
    }
    bytes = fileBytes;
    buildList(table.entries, table.version, fileBytes);
    settleListing({
      status: "listed",
      reasons: new Map(items.map((item) => [item.key, item.reason ?? null])),
    });
    options.onListed?.();
    if (pendingShow !== null) {
      const { group, sample } = pendingShow;
      pendingShow = null;
      showSound(group, sample);
    }
    warmUpIfWanted();
  }

  // The decoder (snd's WASM build, 2.8 MB) is loaded once the section is
  // opened and sounds are listed, not for every character that is loaded.
  let warmUpWanted = false;
  let warmedUp = false;
  function warmUpIfWanted(): void {
    if (!warmUpWanted || warmedUp || items.length === 0) return;
    warmedUp = true;
    (
      options.warmUp ?? (() => warmUpSoundDecoder(options.soundDecoderOptions))
    )();
  }

  function paintAll(): void {
    paintStatic();
    if (loadFailure !== null) {
      notice.setAttribute(
        "heading",
        t("soundBrowser.noticeHeading", "No sounds to show"),
      );
      notice.textContent = noticeFor();
      notice.hidden = false;
    } else {
      notice.hidden = true;
    }
    reading.hidden = !isReading;
    const readingLabel = t("soundBrowser.reading", "Reading {{file}}…", {
      file: sndFileName,
    });
    readingText.textContent = isReading ? readingLabel : "";
    readingBar.setAttribute("label", readingLabel.replace(/…$/, ""));
    for (const item of items) {
      item.words = wordsOf(item);
      paintRow(item);
    }
    paintGroups();
    filter();
    paintDetail();
    paintStatus();
  }

  // `start` settles what it can at once (no file named, not in the folder)
  // before it waits for the bytes.
  const started = start();
  paintAll();
  void started.then(() => {
    if (tornDown) return;
    paintAll();
  });

  const stopLocale = onLocaleChange(paintAll);
  currentTeardown = () => {
    tornDown = true;
    playToken += 1;
    player.stop();
    effectPlayer?.stop();
    detachNavigation();
    stopLocale();
  };

  return {
    pause() {
      if (playing !== null) stopPlayback();
    },
    hasSound: (group, sample) => findItem(group, sample) !== undefined,
    hasSounds: () => items.length > 0,
    showSound,
    playEffect,
    prepare() {
      warmUpWanted = true;
      warmUpIfWanted();
    },
    listing: () => listing,
    statesRead() {
      statesKnown = true;
      references = soundReferences(data.stateDefs);
      for (const item of items) {
        item.states = references.playedBy.get(item.key) ?? [];
      }
      paintAll();
    },
  };
}
