import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Registers the `wuik-*` custom elements the browser is made of.
import "@openkakutou/web-ui-kit";
import { readFileAsBytes } from "../input/character-file-input.ts";
import type { GatheredFile } from "../input/folder-entries.ts";
import type { SectionNavigation } from "../shell/navigation.ts";
import type { CharacterData, Controller, StateDef } from "../wasm/types.ts";
import { snd, wav } from "./snd-fixtures.ts";
import {
  type SoundPlayer,
  VOLUME_STORAGE_KEY,
  renderSoundBrowser,
} from "./sound-browser.ts";
import type { DecodedSound } from "./sound-decoder.ts";

function state(number: number, controllers: Controller[] = []): StateDef {
  return {
    number,
    type: "S",
    moveType: "I",
    physics: "S",
    anim: 0,
    ctrl: true,
    powerAdd: 0,
    juggle: 0,
    faceP2: false,
    hitDefPersist: false,
    moveHitPersist: false,
    hitCountPersist: false,
    sprPriority: 0,
    headerExprs: {},
    controllers,
  };
}

function playSnd(value: string): Controller {
  return { type: "PlaySnd", triggers: [], parameters: { value } };
}

function character(overrides: Partial<CharacterData> = {}): CharacterData {
  return {
    name: "Test",
    author: "",
    animations: [],
    sprites: [],
    stateDefs: [],
    palettes: [],
    spriteFile: "",
    animationFile: "",
    soundFile: "test.snd",
    commandFile: "",
    constantsFile: "",
    stateFiles: [],
    commands: {
      remap: {},
      defaults: { time: 0, bufferTime: 0 },
      commands: [],
      states: [],
    },
    ...overrides,
  };
}

function gathered(
  name: string,
  bytes: Uint8Array,
  folder = "chars/test",
): GatheredFile {
  return {
    file: new File([bytes as BlobPart], name),
    relativePath: `${folder}/${name}`,
  };
}

function fakePlayer() {
  const calls: string[] = [];
  let onEnded: (() => void) | undefined;
  const player: SoundPlayer = {
    play: vi.fn((sound, volume, ended) => {
      calls.push(`play:${sound.pcm.length}@${volume}`);
      onEnded = ended;
    }),
    stop: vi.fn(() => {
      calls.push("stop");
      onEnded = undefined;
    }),
    setVolume: vi.fn((volume) => {
      calls.push(`volume:${volume}`);
    }),
  };
  return { player, calls, finish: () => onEnded?.() };
}

const okDecode = (frames = 4) =>
  vi.fn(
    async (): Promise<DecodedSound> => ({
      ok: true,
      sampleRate: 11025,
      channels: 1,
      bitsPerSample: 16,
      pcm: new Int16Array(frames),
    }),
  );

const SOUNDS = snd([
  { group: 0, sample: 0, blob: wav({ frames: 11025 }) },
  {
    group: 0,
    sample: 1,
    blob: wav({ rate: 22050, channels: 2, frames: 11025 }),
  },
  { group: 5, sample: 0, blob: wav({ tag: 85 }) },
  { group: 5, sample: 1, blob: wav({ bits: 8, frames: 5512 }) },
]);

interface Setup {
  root: HTMLElement;
  fake: ReturnType<typeof fakePlayer>;
  decode: ReturnType<typeof okDecode>;
}

async function open(
  options: {
    character?: CharacterData;
    files?: GatheredFile[];
    decode?: ReturnType<typeof okDecode>;
  } = {},
): Promise<Setup> {
  const root = document.createElement("div");
  document.body.append(root);
  const fake = fakePlayer();
  const decode = options.decode ?? okDecode();
  renderSoundBrowser(
    root,
    options.character ?? character(),
    options.files ?? [gathered("test.snd", SOUNDS)],
    {
      readFileBytes: readFileAsBytes,
      decode,
      createPlayer: () => fake.player,
      warmUp: () => undefined,
    },
  );
  await vi.waitFor(() => {
    expect(
      root.querySelector<HTMLElement>(".sound-browser__reading")?.hidden,
    ).toBe(true);
  });
  return { root, fake, decode };
}

function rowOf(root: HTMLElement, group: number, sample: number): HTMLElement {
  const row = root.querySelector<HTMLElement>(
    `.sound-browser__sound[data-group="${group}"][data-sample="${sample}"]`,
  );
  if (row === null) throw new Error(`no row ${group},${sample}`);
  return row;
}

function shown(element: Element): boolean {
  return element.closest("[hidden]") === null;
}

function shownKeys(root: HTMLElement): string[] {
  return [...root.querySelectorAll<HTMLElement>(".sound-browser__sound")]
    .filter(shown)
    .map((row) => `${row.dataset.group},${row.dataset.sample}`);
}

function groupToggle(root: HTMLElement, text: string): HTMLElement {
  const toggle = [
    ...root.querySelectorAll<HTMLElement>(".sound-browser__group-toggle"),
  ].find((candidate) => candidate.textContent?.includes(text));
  if (toggle === undefined) throw new Error(`no group ${text}`);
  return toggle;
}

function search(root: HTMLElement, value: string): void {
  root
    .querySelector(".sound-browser__search")
    ?.dispatchEvent(
      new CustomEvent("wuik-input", { detail: { value }, bubbles: true }),
    );
}

beforeEach(() => {
  document.body.replaceChildren();
  window.localStorage.clear();
});

afterEach(() => {
  window.localStorage.clear();
});

describe("renderSoundBrowser: what is there to list", () => {
  it("renders nothing when no character is loaded", () => {
    const root = document.createElement("div");
    renderSoundBrowser(root, null, []);
    expect(root.children).toHaveLength(0);
  });

  it("says a character names no sound file, and is not an error", async () => {
    const { root } = await open({ character: character({ soundFile: "" }) });
    expect(root.querySelector(".sound-browser__notice")?.textContent).toContain(
      "This character has no sound file.",
    );
    expect(root.querySelector(".sound-browser__sound")).toBeNull();
    const notice = root.querySelector(".sound-browser__notice");
    expect(notice?.tagName).toBe("WUIK-EMPTY-STATE");
    expect(notice?.getAttribute("heading")).toBe("No sounds to show");
  });

  it("says the sound file the .def names is not in the folder", async () => {
    const { root } = await open({ files: [] });
    expect(root.querySelector(".sound-browser__notice")?.textContent).toContain(
      "The sound file test.snd is not in the folder.",
    );
  });

  it("says two files share the name of the sound file, and reads neither", async () => {
    const { root } = await open({
      files: [
        gathered("test.snd", SOUNDS, "a"),
        gathered("test.snd", SOUNDS, "b"),
      ],
    });
    expect(root.querySelector(".sound-browser__notice")?.textContent).toContain(
      "2 files are named test.snd",
    );
  });

  it("says why a file that is no .snd could not be read, apart from the empty state", async () => {
    const { root } = await open({
      files: [
        gathered(
          "test.snd",
          new TextEncoder().encode("RIFF0000WAVEfmt 0000000000"),
        ),
      ],
    });
    const notice = root.querySelector(".sound-browser__notice");
    expect(notice?.textContent).toContain(
      "The sound file test.snd could not be read",
    );
    expect(notice?.textContent).toContain("unexpected signature");
  });

  it("shows how much of the file is read, piece by piece", async () => {
    const root = document.createElement("div");
    let report: (done: number, total: number) => void = () => undefined;
    renderSoundBrowser(root, character(), [gathered("test.snd", SOUNDS)], {
      readFileBytes: (_file, onProgress) =>
        new Promise(() => {
          report = onProgress ?? report;
        }),
      decode: okDecode(),
      createPlayer: () => fakePlayer().player,
    });
    report(30, 120);
    const progress = root.querySelector(
      ".sound-browser__reading wuik-progress",
    );
    expect(progress?.getAttribute("value")).toBe("30");
    expect(progress?.getAttribute("max")).toBe("120");
    expect(progress?.getAttribute("value-text")).toBe("25 %");
  });

  it("says a file that holds no sound holds none", async () => {
    const { root } = await open({ files: [gathered("test.snd", snd([]))] });
    expect(root.querySelector(".sound-browser__notice")?.textContent).toContain(
      "test.snd holds no sound.",
    );
  });

  it("says the file is being read until its table is there", async () => {
    const root = document.createElement("div");
    let release: (bytes: Uint8Array) => void = () => undefined;
    renderSoundBrowser(root, character(), [gathered("test.snd", SOUNDS)], {
      readFileBytes: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
      decode: okDecode(),
      createPlayer: () => fakePlayer().player,
    });
    expect(
      root.querySelector(".sound-browser__reading")?.textContent,
    ).toContain("Reading test.snd");
    const progress = root.querySelector(
      ".sound-browser__reading wuik-progress",
    );
    expect(progress?.getAttribute("label")).toBe("Reading test.snd");
    expect(progress?.hasAttribute("value")).toBe(false);
    release(SOUNDS);
    await vi.waitFor(() => {
      expect(
        root.querySelector<HTMLElement>(".sound-browser__reading")?.hidden,
      ).toBe(true);
    });
    expect(root.querySelector(".sound-browser__sound")).not.toBeNull();
  });

  it("does not let a file read for the character before show in the one that replaced it", async () => {
    const root = document.createElement("div");
    let releaseFirst: (bytes: Uint8Array) => void = () => undefined;
    renderSoundBrowser(root, character(), [gathered("test.snd", SOUNDS)], {
      readFileBytes: () =>
        new Promise((resolve) => {
          releaseFirst = resolve;
        }),
      decode: okDecode(),
      createPlayer: () => fakePlayer().player,
    });
    renderSoundBrowser(root, character({ soundFile: "" }), [], {
      createPlayer: () => fakePlayer().player,
    });
    releaseFirst(SOUNDS);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(root.querySelector(".sound-browser__sound")).toBeNull();
    expect(root.querySelector(".sound-browser__notice")?.textContent).toContain(
      "no sound file",
    );
  });
});

describe("renderSoundBrowser: the list", () => {
  it("opens with a section header named Sounds", async () => {
    const { root } = await open();
    const header = root.querySelector("wuik-section-header");
    expect(header?.getAttribute("heading")).toBe("Sounds");
  });

  it("groups the sounds by group, with a count, the first group open and the others folded", async () => {
    const { root } = await open();
    const labels = [
      ...root.querySelectorAll(".sound-browser__group-toggle"),
    ].map((t) => (t.textContent ?? "").replace(/\s+/g, " ").trim());
    expect(labels).toEqual(["Group 0 (2)", "Group 5 (2)"]);
    expect(shownKeys(root)).toEqual(["0,0", "0,1"]);
    groupToggle(root, "Group 5").click();
    expect(shownKeys(root)).toEqual(["0,0", "0,1", "5,0", "5,1"]);
  });

  it(
    "builds the rows of a group only when it opens, so that a big file opens fast",
    { timeout: 30_000 },
    async () => {
      const entries = Array.from({ length: 3000 }, (_, index) => ({
        group: Math.floor(index / 100),
        sample: index % 100,
        blob: wav({ frames: 1 }),
      }));
      const { root } = await open({
        files: [gathered("test.snd", snd(entries))],
      });
      expect(root.querySelectorAll(".sound-browser__sound")).toHaveLength(100);
      expect(root.querySelector(".sound-browser__count")?.textContent).toBe(
        "Sounds: 3000",
      );
      groupToggle(root, "Group 7 ").click();
      expect(root.querySelectorAll(".sound-browser__sound")).toHaveLength(200);
    },
  );

  it("shows on each row the format and the length read from the file, without decoding anything", async () => {
    const { root, decode } = await open();
    expect(rowOf(root, 0, 0).textContent).toContain(
      "11025 Hz, mono, 16-bit, 1.00 s",
    );
    expect(rowOf(root, 0, 1).textContent).toContain(
      "22050 Hz, stereo, 16-bit, 0.50 s",
    );
    expect(decode).not.toHaveBeenCalled();
  });

  it("lists a sound that cannot be decoded, with the reason, and counts it", async () => {
    const { root } = await open();
    groupToggle(root, "Group 5").click();
    const row = rowOf(root, 5, 0);
    expect(row.textContent).toContain(
      "unsupported WAVE format tag 85 (only PCM is supported)",
    );
    expect(row.classList.contains("sound-browser__sound--undecodable")).toBe(
      true,
    );
    expect(root.querySelector(".sound-browser__count")?.textContent).toBe(
      "Sounds: 4, 1 cannot be decoded",
    );
  });

  it("counts the states of a sound that many play, in its row, and keeps the full list for its detail and its tooltip", async () => {
    const { root } = await open({
      character: character({
        stateDefs: [200, 210, 220, 230].map((number) =>
          state(number, [playSnd("0, 0")]),
        ),
      }),
    });
    expect(rowOf(root, 0, 0).textContent).toContain("4 states");
    expect(rowOf(root, 0, 0).textContent).not.toContain("States 200");
    expect(rowOf(root, 0, 0).hasAttribute("truncate")).toBe(true);
    expect(rowOf(root, 0, 0).hasAttribute("title")).toBe(false);
    rowOf(root, 0, 0).click();
    expect(root.querySelector(".sound-browser__played-by")?.textContent).toBe(
      "Played by states 200, 210, 220, 230.",
    );
  });

  it("says which states play each sound, and that no state plays the others", async () => {
    const { root } = await open({
      character: character({
        stateDefs: [
          state(200, [playSnd("0, 0"), playSnd("F5, 0")]),
          state(210, [playSnd("0, 0")]),
        ],
      }),
    });
    expect(rowOf(root, 0, 0).textContent).toContain("States 200, 210");
    expect(rowOf(root, 0, 1).textContent).toContain("No state plays it");
  });
});

describe("renderSoundBrowser: states not read yet", () => {
  async function openUnread() {
    const root = document.createElement("div");
    document.body.append(root);
    const data = character({ stateDefs: [state(200), state(210)] });
    const handle = renderSoundBrowser(
      root,
      data,
      [gathered("test.snd", SOUNDS)],
      {
        readFileBytes: readFileAsBytes,
        decode: okDecode(),
        createPlayer: () => fakePlayer().player,
        warmUp: () => undefined,
        statesRead: false,
      },
    );
    await vi.waitFor(() => {
      expect(
        root.querySelector<HTMLElement>(".sound-browser__reading")?.hidden,
      ).toBe(true);
    });
    return { root, handle, data };
  }

  it("does not claim that no state plays a sound before the states are read", async () => {
    const { root } = await openUnread();
    expect(rowOf(root, 0, 1).textContent).not.toContain("No state plays it");
    expect(rowOf(root, 0, 0).textContent).not.toContain("States");
  });

  it("names the states that play each sound once they are read", async () => {
    const { root, handle, data } = await openUnread();
    data.stateDefs = [
      state(200, [playSnd("0, 0")]),
      state(210, [playSnd("0, 0")]),
    ];
    handle.statesRead();
    expect(rowOf(root, 0, 0).textContent).toContain("States 200, 210");
    expect(rowOf(root, 0, 1).textContent).toContain("No state plays it");
  });
});

describe("renderSoundBrowser: listing", () => {
  function render(files: GatheredFile[], data = character()) {
    const root = document.createElement("div");
    document.body.append(root);
    return renderSoundBrowser(root, data, files, {
      readFileBytes: readFileAsBytes,
      decode: okDecode(),
      createPlayer: () => fakePlayer().player,
      warmUp: () => undefined,
    });
  }

  it("says, once the sounds are listed, which of them cannot be decoded and why", async () => {
    const listing = await render([gathered("test.snd", SOUNDS)]).listing();
    expect(listing.status).toBe("listed");
    if (listing.status !== "listed") throw new Error("expected a listing");
    expect(listing.reasons.get("0,0")).toBeNull();
    expect(listing.reasons.has("9,9")).toBe(false);
    expect(
      [...listing.reasons.values()].filter((reason) => reason !== null),
    ).toHaveLength(1);
  });

  it("says there is nothing to look in when the .snd is not in the folder, or none is named", async () => {
    expect(await render([]).listing()).toEqual({ status: "unavailable" });
    expect(await render([], character({ soundFile: "" })).listing()).toEqual({
      status: "unavailable",
    });
  });
});

describe("renderSoundBrowser: loading the decoder", () => {
  it("does not load the decoder when the sounds are listed: only when the section is opened or a sound plays", async () => {
    const root = document.createElement("div");
    const warmUp = vi.fn();
    const handle = renderSoundBrowser(
      root,
      character(),
      [gathered("test.snd", SOUNDS)],
      {
        readFileBytes: readFileAsBytes,
        decode: okDecode(),
        createPlayer: () => fakePlayer().player,
        warmUp,
      },
    );
    await vi.waitFor(() =>
      expect(root.querySelector(".sound-browser__sound")).not.toBeNull(),
    );
    expect(warmUp).not.toHaveBeenCalled();
    handle.prepare();
    handle.prepare();
    expect(warmUp).toHaveBeenCalledTimes(1);
  });

  it("does not load it for a character with no sound to play", async () => {
    const root = document.createElement("div");
    const warmUp = vi.fn();
    const handle = renderSoundBrowser(root, character({ soundFile: "" }), [], {
      warmUp,
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    handle.prepare();
    expect(warmUp).not.toHaveBeenCalled();
  });
});

describe("renderSoundBrowser: playing", () => {
  it("decodes a sound when it is clicked, not before, and plays it at the volume kept", async () => {
    const { root, fake, decode } = await open();
    expect(decode).not.toHaveBeenCalled();
    rowOf(root, 0, 0).click();
    await vi.waitFor(() => expect(fake.player.play).toHaveBeenCalled());
    expect(decode).toHaveBeenCalledTimes(1);
    const entry = (
      decode.mock.calls[0] as unknown as [
        Uint8Array,
        { group: number; sample: number },
      ]
    )[1];
    expect([entry.group, entry.sample]).toEqual([0, 0]);
    expect(fake.calls.find((call) => call.startsWith("play"))).toBe(
      "play:4@0.8",
    );
    expect(rowOf(root, 0, 0).hasAttribute("selected")).toBe(true);
    expect(root.querySelector(".sound-browser__status")?.textContent).toBe(
      "Playing 0, 0",
    );
    expect(root.querySelector(".sound-browser__play")?.textContent).toBe(
      "Stop",
    );
  });

  it("plays one sound at a time: starting another stops the first", async () => {
    const { root, fake } = await open();
    rowOf(root, 0, 0).click();
    await vi.waitFor(() => expect(fake.player.play).toHaveBeenCalledTimes(1));
    rowOf(root, 0, 1).click();
    await vi.waitFor(() => expect(fake.player.play).toHaveBeenCalledTimes(2));
    const order = fake.calls.filter(
      (call) => call.startsWith("play") || call === "stop",
    );
    expect(order).toEqual(["stop", "play:4@0.8", "stop", "play:4@0.8"]);
    expect(rowOf(root, 0, 0).hasAttribute("selected")).toBe(false);
    expect(rowOf(root, 0, 1).hasAttribute("selected")).toBe(true);
  });

  it("stops with the Stop button, and goes back to Play", async () => {
    const { root, fake } = await open();
    rowOf(root, 0, 0).click();
    await vi.waitFor(() => expect(fake.player.play).toHaveBeenCalled());
    root.querySelector<HTMLElement>(".sound-browser__play")?.click();
    expect(fake.player.stop).toHaveBeenCalled();
    expect(root.querySelector(".sound-browser__play")?.textContent).toBe(
      "Play",
    );
    expect(root.querySelector(".sound-browser__status")?.textContent).toBe("");
  });

  it("stops on Escape, from anywhere in the section", async () => {
    const { root, fake } = await open();
    rowOf(root, 0, 0).click();
    await vi.waitFor(() => expect(fake.player.play).toHaveBeenCalled());
    root
      .querySelector(".sound-browser__search")
      ?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    expect(fake.calls.at(-1)).toBe("stop");
    expect(root.querySelector(".sound-browser__play")?.textContent).toBe(
      "Play",
    );
  });

  it("goes back to Play by itself when the sound ends", async () => {
    const { root, fake } = await open();
    rowOf(root, 0, 0).click();
    await vi.waitFor(() => expect(fake.player.play).toHaveBeenCalled());
    fake.finish();
    expect(root.querySelector(".sound-browser__play")?.textContent).toBe(
      "Play",
    );
  });

  it("plays the selected sound again from the Play button", async () => {
    const { root, fake } = await open();
    rowOf(root, 0, 0).click();
    await vi.waitFor(() => expect(fake.player.play).toHaveBeenCalledTimes(1));
    fake.finish();
    root.querySelector<HTMLElement>(".sound-browser__play")?.click();
    await vi.waitFor(() => expect(fake.player.play).toHaveBeenCalledTimes(2));
  });

  it("decodes a sound once, however often it is played", async () => {
    const { root, fake, decode } = await open();
    rowOf(root, 0, 0).click();
    await vi.waitFor(() => expect(fake.player.play).toHaveBeenCalledTimes(1));
    rowOf(root, 0, 0).click();
    await vi.waitFor(() => expect(fake.player.play).toHaveBeenCalledTimes(2));
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it("says why when snd refuses a sound at the click, marks it, and plays nothing", async () => {
    const decode = vi.fn(
      async (): Promise<DecodedSound> => ({
        ok: false,
        error: "truncated 16-bit sample data",
      }),
    );
    const { root, fake } = await open({ decode });
    rowOf(root, 0, 0).click();
    await vi.waitFor(() => {
      expect(
        root.querySelector(".sound-browser__status")?.textContent,
      ).toContain("truncated 16-bit sample data");
    });
    expect(fake.player.play).not.toHaveBeenCalled();
    expect(
      rowOf(root, 0, 0).classList.contains("sound-browser__sound--undecodable"),
    ).toBe(true);
    expect(rowOf(root, 0, 0).textContent).toContain(
      "truncated 16-bit sample data",
    );
  });

  it("lets snd have the last word: a sound the list flagged plays when snd decodes it", async () => {
    const { root, fake } = await open();
    groupToggle(root, "Group 5").click();
    rowOf(root, 5, 0).click();
    await vi.waitFor(() => expect(fake.player.play).toHaveBeenCalled());
    expect(
      rowOf(root, 5, 0).classList.contains("sound-browser__sound--undecodable"),
    ).toBe(false);
  });

  it("is stopped by pause(), as when the section is left", async () => {
    const root = document.createElement("div");
    const fake = fakePlayer();
    const handle = renderSoundBrowser(
      root,
      character(),
      [gathered("test.snd", SOUNDS)],
      {
        readFileBytes: readFileAsBytes,
        decode: okDecode(),
        createPlayer: () => fake.player,
      },
    );
    await vi.waitFor(() =>
      expect(root.querySelector(".sound-browser__sound")).not.toBeNull(),
    );
    rowOf(root, 0, 0).click();
    await vi.waitFor(() => expect(fake.player.play).toHaveBeenCalled());
    handle.pause();
    expect(fake.calls.at(-1)).toBe("stop");
  });
});

describe("renderSoundBrowser: volume", () => {
  it("keeps the volume from one visit to the next", async () => {
    const first = await open();
    const slider = first.root.querySelector<HTMLElement>(
      ".sound-browser__volume",
    );
    slider?.dispatchEvent(
      new CustomEvent("wuik-input", { detail: { value: 35 }, bubbles: true }),
    );
    expect(window.localStorage.getItem(VOLUME_STORAGE_KEY)).toBe("35");
    expect(first.fake.calls).toContain("volume:0.35");

    const second = await open();
    expect(
      second.root
        .querySelector(".sound-browser__volume")
        ?.getAttribute("value"),
    ).toBe("35");
    rowOf(second.root, 0, 0).click();
    await vi.waitFor(() => expect(second.fake.player.play).toHaveBeenCalled());
    expect(second.fake.calls.find((call) => call.startsWith("play"))).toBe(
      "play:4@0.35",
    );
  });

  it("ignores a remembered volume that is not a number from 0 to 100", async () => {
    window.localStorage.setItem(VOLUME_STORAGE_KEY, "loud");
    const { root } = await open();
    expect(
      root.querySelector(".sound-browser__volume")?.getAttribute("value"),
    ).toBe("80");
    window.localStorage.setItem(VOLUME_STORAGE_KEY, "400");
    const again = await open();
    expect(
      again.root.querySelector(".sound-browser__volume")?.getAttribute("value"),
    ).toBe("80");
  });

  it("changes the volume of the sound that is playing", async () => {
    const { root, fake } = await open();
    rowOf(root, 0, 0).click();
    await vi.waitFor(() => expect(fake.player.play).toHaveBeenCalled());
    root
      .querySelector(".sound-browser__volume")
      ?.dispatchEvent(
        new CustomEvent("wuik-input", { detail: { value: 10 }, bubbles: true }),
      );
    expect(fake.player.setVolume).toHaveBeenLastCalledWith(0.1);
  });

  it("keeps working where the storage is blocked", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const { root } = await open();
    expect(
      root.querySelector(".sound-browser__volume")?.getAttribute("value"),
    ).toBe("80");
    root
      .querySelector(".sound-browser__volume")
      ?.dispatchEvent(
        new CustomEvent("wuik-input", { detail: { value: 20 }, bubbles: true }),
      );
    vi.restoreAllMocks();
  });
});

describe("renderSoundBrowser: the detail of a sound", () => {
  it("names the states that play the sound selected, and says when none does", async () => {
    const { root } = await open({
      character: character({
        stateDefs: [
          state(200, [playSnd("0, 0")]),
          state(300, [playSnd("0,0")]),
        ],
      }),
    });
    rowOf(root, 0, 0).click();
    const played = root.querySelector(".sound-browser__played-by");
    expect(played?.textContent).toBe("Played by states 200, 300.");
    rowOf(root, 0, 1).click();
    expect(root.querySelector(".sound-browser__played-by")?.textContent).toBe(
      "No state of this character plays this sound.",
    );
  });

  it("gives the format and the length of the selected sound, or why it cannot be decoded", async () => {
    const { root } = await open();
    rowOf(root, 0, 1).click();
    expect(root.querySelector(".sound-browser__format")?.textContent).toBe(
      "22050 Hz, stereo, 16-bit, 0.50 s",
    );
  });
});

describe("renderSoundBrowser: search", () => {
  it("finds a sound by its group and its sample, however they are typed", async () => {
    const { root } = await open();
    search(root, "5 1");
    expect(shownKeys(root)).toEqual(["5,1"]);
    search(root, "5,0");
    expect(shownKeys(root)).toEqual(["5,0"]);
    search(root, "0");
    expect(shownKeys(root)).toEqual(["0,0", "0,1", "5,0"]);
  });

  it("finds the sounds a state plays, by the state's number", async () => {
    const { root } = await open({
      character: character({ stateDefs: [state(200, [playSnd("5, 1")])] }),
    });
    search(root, "state 200");
    expect(shownKeys(root)).toEqual(["5,1"]);
    search(root, "200");
    expect(shownKeys(root)).toEqual(["5,1"]);
  });

  it("finds the sounds no state plays, and the ones that cannot be decoded", async () => {
    const { root } = await open({
      character: character({ stateDefs: [state(200, [playSnd("0, 0")])] }),
    });
    search(root, "unused");
    expect(shownKeys(root)).toEqual(["0,1", "5,0", "5,1"]);
    search(root, "undecodable");
    expect(shownKeys(root)).toEqual(["5,0"]);
    search(root, "format");
    expect(shownKeys(root)).toEqual(["5,0"]);
  });

  it("opens the groups that match, counts the matches, and says when nothing matches", async () => {
    const { root } = await open();
    search(root, "5");
    expect(root.querySelector(".sound-browser__count")?.textContent).toBe(
      "Sounds: 2 of 4",
    );
    search(root, "zzz");
    expect(shownKeys(root)).toEqual([]);
    expect(
      root.querySelector<HTMLElement>(".sound-browser__empty-search")?.hidden,
    ).toBe(false);
    search(root, "");
    expect(shownKeys(root)).toEqual(["0,0", "0,1"]);
  });

  it("plays the first match on Enter in the search field", async () => {
    const { root, fake } = await open();
    search(root, "5 1");
    root
      .querySelector(".sound-browser__search")
      ?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    await vi.waitFor(() => expect(fake.player.play).toHaveBeenCalled());
    expect(rowOf(root, 5, 1).hasAttribute("selected")).toBe(true);
  });
  describe("renderSoundBrowser: links to the other sections", () => {
    function navigation(canOpen: (target: unknown) => boolean = () => true) {
      const opened: unknown[] = [];
      const nav: SectionNavigation = {
        canOpen: canOpen as SectionNavigation["canOpen"],
        open: (target, from) => {
          opened.push([target, from]);
        },
        onChange: () => () => undefined,
      };
      return { nav, opened };
    }

    async function openWith(
      nav: SectionNavigation | undefined,
      onListed?: () => void,
    ) {
      const root = document.createElement("div");
      document.body.append(root);
      const handle = renderSoundBrowser(
        root,
        character({
          stateDefs: [
            state(200, [playSnd("0, 0")]),
            state(400, [playSnd("0, 0")]),
          ],
        }),
        [gathered("test.snd", SOUNDS)],
        {
          readFileBytes: readFileAsBytes,
          decode: okDecode(),
          createPlayer: () => fakePlayer().player,
          warmUp: () => undefined,
          navigation: nav,
          onListed,
        },
      );
      await vi.waitFor(() => {
        expect(root.querySelector(".sound-browser__sound")).not.toBeNull();
      });
      return { root, handle };
    }

    it("makes the states that play the sound links to the Commands section", async () => {
      const { nav, opened } = navigation();
      const { root } = await openWith(nav);
      rowOf(root, 0, 0).click();
      const played = root.querySelector(".sound-browser__played-by");
      expect(played?.textContent).toBe("Played by states 200, 400.");
      const links = played?.querySelectorAll("a") ?? [];
      expect([...links].map((link) => link.getAttribute("href"))).toEqual([
        "#commands/200",
        "#commands/400",
      ]);
      links[0]?.click();
      expect(opened).toEqual([
        [{ section: "commands", state: 200 }, "sounds:state:200"],
      ]);
    });

    it("leaves a state as text when no file defines it", async () => {
      const { nav } = navigation(
        (target) => (target as { state?: number }).state !== 400,
      );
      const { root } = await openWith(nav);
      rowOf(root, 0, 0).click();
      expect(root.querySelectorAll(".sound-browser__played-by a")).toHaveLength(
        1,
      );
      expect(root.querySelector(".sound-browser__played-by")?.textContent).toBe(
        "Played by states 200, 400.",
      );
    });

    it("tells, once the sounds are listed, that they can be opened", async () => {
      const onListed = vi.fn();
      await openWith(navigation().nav, onListed);
      expect(onListed).toHaveBeenCalledTimes(1);
    });

    it("is told a sound to show: its group opens, it is chosen, nothing is played", async () => {
      const { root, handle } = await openWith(navigation().nav);
      expect(handle.hasSound(5, 1)).toBe(true);
      expect(handle.hasSound(9, 9)).toBe(false);
      expect(handle.showSound(5, 1)).toBe(true);
      expect(rowOf(root, 5, 1).hasAttribute("selected")).toBe(true);
      expect(shown(rowOf(root, 5, 1))).toBe(true);
      expect(
        root.querySelector(".sound-browser__detail-name")?.textContent,
      ).toBe("Sound 5, 1");
      expect(root.querySelector(".sound-browser__status")?.textContent).toBe(
        "",
      );
      expect(handle.showSound(9, 9)).toBe(false);
    });

    it("clears a search that hides the sound shown", async () => {
      const { root, handle } = await openWith(navigation().nav);
      search(root, "zzz");
      handle.showSound(0, 1);
      expect(shown(rowOf(root, 0, 1))).toBe(true);
    });

    it("keeps a sound to show until the list is there, then shows it", async () => {
      const root = document.createElement("div");
      document.body.append(root);
      let release: (bytes: Uint8Array) => void = () => undefined;
      const handle = renderSoundBrowser(
        root,
        character(),
        [gathered("test.snd", SOUNDS)],
        {
          readFileBytes: () =>
            new Promise((resolve) => {
              release = resolve;
            }),
          decode: okDecode(),
          createPlayer: () => fakePlayer().player,
          warmUp: () => undefined,
        },
      );
      expect(handle.hasSound(5, 1)).toBe(false);
      expect(handle.showSound(5, 1)).toBe(false);
      release(SOUNDS);
      await vi.waitFor(() => expect(handle.hasSound(5, 1)).toBe(true));
      // It was asked for before the list was there: chosen as soon as it is.
      expect(rowOf(root, 5, 1).hasAttribute("selected")).toBe(true);
    });
  });
  describe("renderSoundBrowser: sounds for the other sections", () => {
    it("plays a sound of the character as an effect, at the volume of the section, apart from the sound being browsed", async () => {
      const players: ReturnType<typeof fakePlayer>[] = [];
      const root = document.createElement("div");
      document.body.append(root);
      window.localStorage.setItem(VOLUME_STORAGE_KEY, "50");
      const decode = okDecode(6);
      const handle = renderSoundBrowser(
        root,
        character(),
        [gathered("test.snd", SOUNDS)],
        {
          readFileBytes: readFileAsBytes,
          decode,
          createPlayer: () => {
            const fake = fakePlayer();
            players.push(fake);
            return fake.player;
          },
          warmUp: () => undefined,
        },
      );
      await vi.waitFor(() => expect(handle.hasSound(0, 1)).toBe(true));
      const browsing = players[0];
      handle.playEffect(0, 1);
      await vi.waitFor(() => expect(players.length).toBe(2));
      const effects = players[1];
      await vi.waitFor(() => expect(effects?.player.play).toHaveBeenCalled());
      expect(effects?.calls.find((call) => call.startsWith("play"))).toBe(
        "play:6@0.5",
      );
      expect(browsing?.player.play).not.toHaveBeenCalled();
    });

    it("plays nothing for a sound the file does not hold, and never throws", async () => {
      const { root } = await open();
      const handle = renderSoundBrowser(
        root,
        character(),
        [gathered("test.snd", SOUNDS)],
        {
          readFileBytes: readFileAsBytes,
          decode: okDecode(),
          createPlayer: () => fakePlayer().player,
          warmUp: () => undefined,
        },
      );
      expect(() => handle.playEffect(9, 9)).not.toThrow();
    });
  });
});
