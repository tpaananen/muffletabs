import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { LOOK_KEY, Look, NOVA_DEFAULT_MAJOR } from "../src/lib/appearance.ts";
import { MessageId } from "../src/lib/messages.ts";
import { ElementId } from "../src/options/elements.ts";
import { initAppearance, showCachedLook } from "../src/options/look.ts";
import { fakeStorage } from "./fakes.ts";
import { byId, fakeStorageEvents, fakeT, loadOptionsPage, type PageWindow, settle } from "./options-page.ts";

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

async function start(stored: Record<string, unknown> = {}, version = NOVA_VERSION) {
  const look = fakeStorage(stored);
  const cache = fakeCache();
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
const radio = (id: string) => byId<HTMLInputElement>(id);

async function change(input: HTMLInputElement, checked: boolean): Promise<void> {
  input.checked = checked;
  input.dispatchEvent(new window.Event("change") as unknown as Event);
  await settle();
}

describe("options page: look", () => {
  it("opens in the cached look, and ignores an unknown or unreadable one", () => {
    showCachedLook(() => fakeCache({ resolvedLook: Look.Classic }));
    assert.equal(shownLook(), Look.Classic);

    loadOptionsPage();
    showCachedLook(() => fakeCache({ resolvedLook: "neon" }));
    assert.equal(shownLook(), undefined);

    showCachedLook(() => {
      throw new Error("site data blocked");
    });
    assert.equal(shownLook(), undefined);
  });

  it("with Automatic, shows the version's look and disables the choices", async () => {
    const { cache } = await start({ [LOOK_KEY]: Look.Auto }, CLASSIC_VERSION);
    assert.equal(byId<HTMLInputElement>(ElementId.LookAuto).checked, true);
    assert.equal(radio(ElementId.LookClassic).checked, true);
    assert.equal(radio(ElementId.LookClassic).disabled, true);
    assert.equal(radio(ElementId.LookNova).disabled, true);
    assert.equal(shownLook(), Look.Classic);
    assert.equal(cache.data.get("resolvedLook"), Look.Classic);
  });

  it("shows a chosen look with the choices enabled", async () => {
    await start({ [LOOK_KEY]: Look.Classic }, NOVA_VERSION);
    assert.equal(byId<HTMLInputElement>(ElementId.LookAuto).checked, false);
    assert.equal(radio(ElementId.LookClassic).checked, true);
    assert.equal(radio(ElementId.LookNova).disabled, false);
    assert.equal(shownLook(), Look.Classic);
  });

  it("saves and shows a picked look", async () => {
    const { look } = await start({ [LOOK_KEY]: Look.Classic });
    await change(radio(ElementId.LookNova), true);
    assert.equal(look.data[LOOK_KEY], Look.Nova);
    assert.equal(shownLook(), Look.Nova);
  });

  it("turning Automatic off keeps the look it picked", async () => {
    const { look } = await start({ [LOOK_KEY]: Look.Auto }, NOVA_VERSION);
    await change(byId<HTMLInputElement>(ElementId.LookAuto), false);
    assert.equal(look.data[LOOK_KEY], Look.Nova);
    assert.equal(radio(ElementId.LookNova).checked, true);
    assert.equal(radio(ElementId.LookNova).disabled, false);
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
