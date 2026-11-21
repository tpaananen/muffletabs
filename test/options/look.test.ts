import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { LOOK_KEY, Look, NOVA_DEFAULT_MAJOR, THEME_KEY, Theme } from "../../src/lib/appearance.ts";
import { MessageId } from "../../src/lib/messages.ts";
import { ElementId } from "../../src/options/elements.ts";
import { initAppearance, showCachedAppearance } from "../../src/options/look.ts";
import { fakeStorage } from "../fakes.ts";
import { byId, fakeStorageEvents, fakeT, loadOptionsPage, type PageWindow, settle } from "../options-page.ts";

const NOVA_VERSION = `${NOVA_DEFAULT_MAJOR}.0`;
const CLASSIC_VERSION = `${NOVA_DEFAULT_MAJOR - 1}.0`;

let window: PageWindow;

beforeEach(() => {
  window = loadOptionsPage();
});

function fakeCache(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

async function start(stored: Record<string, unknown> = {}, version = NOVA_VERSION, cache = fakeCache()) {
  const look = fakeStorage(stored);
  const onStorageChanged = fakeStorageEvents();
  await initAppearance({
    look,
    onStorageChanged,
    runtime: { getBrowserInfo: async () => ({ version }) },
    cache: () => cache,
    t: fakeT,
  });
  return { look, cache, onStorageChanged };
}

const shownLook = () => document.documentElement.dataset.look;
const shownTheme = () => document.documentElement.dataset.theme;
const radio = (id: string) => byId<HTMLInputElement>(id);

async function change(input: HTMLInputElement, checked: boolean): Promise<void> {
  input.checked = checked;
  input.dispatchEvent(new window.Event("change") as unknown as Event);
  await settle();
}

describe("options page: look", () => {
  it("opens in the cached look, and ignores an unknown or unreadable one", () => {
    showCachedAppearance(() => fakeCache({ resolvedLook: Look.Classic }));
    assert.equal(shownLook(), Look.Classic);

    loadOptionsPage();
    showCachedAppearance(() => fakeCache({ resolvedLook: "neon" }));
    assert.equal(shownLook(), undefined);

    showCachedAppearance(() => {
      throw new Error("site data blocked");
    });
    assert.equal(shownLook(), undefined);
  });

  it("with Automatic, checks it and shows the look the version picks", async () => {
    const { cache } = await start({ [LOOK_KEY]: Look.Auto }, CLASSIC_VERSION);
    assert.equal(radio(ElementId.LookAuto).checked, true);
    assert.equal(radio(ElementId.LookClassic).checked, false);
    assert.equal(radio(ElementId.LookNova).checked, false);
    assert.equal(shownLook(), Look.Classic);
    assert.equal(cache.data.get("resolvedLook"), Look.Classic);
  });

  it("shows a chosen look", async () => {
    await start({ [LOOK_KEY]: Look.Classic }, NOVA_VERSION);
    assert.equal(radio(ElementId.LookAuto).checked, false);
    assert.equal(radio(ElementId.LookClassic).checked, true);
    assert.equal(shownLook(), Look.Classic);
  });

  it("saves and shows a picked look", async () => {
    const { look } = await start({ [LOOK_KEY]: Look.Classic });
    await change(radio(ElementId.LookNova), true);
    assert.equal(look.data[LOOK_KEY], Look.Nova);
    assert.equal(shownLook(), Look.Nova);
  });

  it("still saves and shows a picked look when the cache cannot be written", async () => {
    const cache = fakeCache();
    cache.setItem = () => {
      throw new Error("site data blocked");
    };
    const { look } = await start({ [LOOK_KEY]: Look.Classic }, NOVA_VERSION, cache);
    await change(radio(ElementId.LookNova), true);
    assert.equal(look.data[LOOK_KEY], Look.Nova);
    assert.equal(shownLook(), Look.Nova);
  });

  it("picking Automatic saves it and shows the version's look", async () => {
    const { look } = await start({ [LOOK_KEY]: Look.Classic }, NOVA_VERSION);
    await change(radio(ElementId.LookAuto), true);
    assert.equal(look.data[LOOK_KEY], Look.Auto);
    assert.equal(shownLook(), Look.Nova);
  });

  it("goes back to the stored look and explains when saving fails", async () => {
    const { look } = await start({ [LOOK_KEY]: Look.Classic });
    look.set = async () => {
      throw new Error("quota");
    };
    await change(radio(ElementId.LookNova), true);
    assert.equal(byId(ElementId.LookError).textContent, `${MessageId.SaveFailed}(quota)`);
    assert.equal(radio(ElementId.LookClassic).checked, true);
    assert.equal(shownLook(), Look.Classic);
  });

  it("follows a change made in another options page", async () => {
    const { look, onStorageChanged } = await start({ [LOOK_KEY]: Look.Classic });
    await look.set({ [LOOK_KEY]: Look.Nova });
    onStorageChanged.emit({ [LOOK_KEY]: { newValue: Look.Nova } }, "sync");
    await settle();
    assert.equal(shownLook(), Look.Nova);
  });
});

describe("options page: theme", () => {
  it("opens in the cached theme, and ignores an unknown one", () => {
    showCachedAppearance(() => fakeCache({ theme: Theme.Dark }));
    assert.equal(shownTheme(), Theme.Dark);

    loadOptionsPage();
    showCachedAppearance(() => fakeCache({ theme: "sepia" }));
    assert.equal(shownTheme(), undefined);
  });

  it("is Automatic when nothing is stored", async () => {
    const { cache } = await start();
    assert.equal(radio(ElementId.ThemeAuto).checked, true);
    assert.equal(shownTheme(), Theme.Auto);
    assert.equal(cache.data.get("theme"), Theme.Auto);
  });

  it("shows the stored theme", async () => {
    await start({ [THEME_KEY]: Theme.Light });
    assert.equal(radio(ElementId.ThemeLight).checked, true);
    assert.equal(radio(ElementId.ThemeAuto).checked, false);
    assert.equal(shownTheme(), Theme.Light);
  });

  it("saves and shows a picked theme, leaving the look alone", async () => {
    const { look, cache } = await start({ [LOOK_KEY]: Look.Classic });
    await change(radio(ElementId.ThemeDark), true);
    assert.deepEqual(look.data, { [LOOK_KEY]: Look.Classic, [THEME_KEY]: Theme.Dark });
    assert.equal(shownTheme(), Theme.Dark);
    assert.equal(cache.data.get("theme"), Theme.Dark);
    assert.equal(shownLook(), Look.Classic);
  });

  it("goes back to the stored theme and explains when saving fails", async () => {
    const { look } = await start({ [THEME_KEY]: Theme.Light });
    look.set = async () => {
      throw new Error("quota");
    };
    await change(radio(ElementId.ThemeDark), true);
    assert.equal(byId(ElementId.LookError).textContent, `${MessageId.SaveFailed}(quota)`);
    assert.equal(radio(ElementId.ThemeLight).checked, true);
    assert.equal(shownTheme(), Theme.Light);
  });

  it("follows a change made in another options page or on another device", async () => {
    const { look, onStorageChanged } = await start({ [THEME_KEY]: Theme.Light });
    await look.set({ [THEME_KEY]: Theme.Dark });
    onStorageChanged.emit({ [THEME_KEY]: { newValue: Theme.Dark } }, "sync");
    await settle();
    assert.equal(shownTheme(), Theme.Dark);
    assert.equal(radio(ElementId.ThemeDark).checked, true);
  });

  it("re-reads the theme when the sync switch turns", async () => {
    const { look, onStorageChanged } = await start({ [THEME_KEY]: Theme.Light });
    await look.set({ [THEME_KEY]: Theme.Dark });
    onStorageChanged.emit({ syncSettings: { newValue: false } }, "local");
    await settle();
    assert.equal(shownTheme(), Theme.Dark);
  });
});
