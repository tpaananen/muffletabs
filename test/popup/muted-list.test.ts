import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { TrackedList } from "../../src/lib/tracked-tabs.ts";
import { PopupElementId, PopupRowClass } from "../../src/popup/elements.ts";
import { initMutedList, type MutedListDeps, tabHost } from "../../src/popup/muted-list.ts";
import { type FakeTab, fakeStorage, fakeTabs, mutedIds } from "../fakes.ts";
import { byId, fakeStorageEvents, fakeT, settle } from "../options-page.ts";

const html = readFileSync(new URL("../../static/popup/popup.html", import.meta.url), "utf8");
const body = (/<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? "").replace(/<script[\s\S]*?<\/script>/g, "");

function loadPopup(): void {
  const window = new Window({
    settings: { disableJavaScriptFileLoading: true, disableJavaScriptEvaluation: true, disableCSSFileLoading: true },
  });
  window.document.body.innerHTML = body;
  globalThis.document = window.document as unknown as Document;
}

function setup(tabList: FakeTab[], tracked: number[]) {
  const tabs = fakeTabs(tabList);
  const session = fakeStorage({ [TrackedList.GloballyMuted]: tracked });
  const onStorageChanged = fakeStorageEvents();
  const state = { closed: 0, restoreRequests: 0, focusedWindows: [] as number[] };
  const deps: MutedListDeps = {
    session,
    onStorageChanged,
    tabs,
    windows: {
      async update(windowId) {
        state.focusedWindows.push(windowId);
      },
    },
    async restoreAll() {
      state.restoreRequests++;
    },
    close() {
      state.closed++;
    },
    t: fakeT,
  };
  /** What the background script does when the tracked list changes: store it and tell every page. */
  const setTracked = (ids: number[]) => {
    session.data[TrackedList.GloballyMuted] = ids;
    onStorageChanged.emit({ [TrackedList.GloballyMuted]: { newValue: ids } }, "session");
  };
  return { tabs, session, state, deps, onStorageChanged, setTracked };
}

const rows = () => [...byId(PopupElementId.MutedTabs).querySelectorAll("li")];
const rowTitles = () => rows().map((row) => row.querySelector(`.${PopupRowClass.Title}`)?.textContent);
const rowButton = (index: number, className: string) => rows()[index]?.querySelector<HTMLButtonElement>(`.${className}`);

const TABS: FakeTab[] = [
  { id: 1, muted: true, title: "Music", url: "https://music.example/", windowId: 1 },
  { id: 2, muted: true, title: "News", url: "https://news.example/live", windowId: 1 },
  { id: 3, muted: true, title: "Muted by hand", windowId: 1 },
  { id: 4, muted: true, title: "Other window", url: "about:blank", windowId: 2 },
];

describe("muted tabs popup", () => {
  beforeEach(loadPopup);

  it("lists the tracked tabs that are still open, in tab strip order", async () => {
    const { tabs, deps } = setup(structuredClone(TABS), [4, 2, 1, 9]);
    tabs.closed.add(9);
    await initMutedList(deps);
    assert.deepEqual(rowTitles(), ["Music", "News", "Other window"]);
    assert.deepEqual(
      rows().map((row) => row.querySelector(`.${PopupRowClass.Host}`)?.textContent),
      ["music.example", "news.example", ""],
    );
    assert.equal(rowButton(0, PopupRowClass.Unmute)?.getAttribute("aria-label"), "popupUnmuteLabel(Music)");
  });

  it("closes when there is nothing to list", async () => {
    const { state, deps } = setup(structuredClone(TABS), []);
    await initMutedList(deps);
    assert.equal(state.closed, 1);
  });

  it("unmutes one tab and moves focus to the next row", async () => {
    const { tabs, deps } = setup(structuredClone(TABS), [1, 2]);
    await initMutedList(deps);
    rowButton(0, PopupRowClass.Unmute)?.click();
    await settle();
    assert.deepEqual(mutedIds(tabs.tabs), [2, 3, 4]);
    assert.deepEqual(rowTitles(), ["News"]);
    assert.equal(document.activeElement, rowButton(0, PopupRowClass.Unmute));
  });

  it("moves focus to the previous row after unmuting the last one, and to Unmute all after the only one", async () => {
    const { deps } = setup(structuredClone(TABS), [1, 2]);
    await initMutedList(deps);
    rowButton(1, PopupRowClass.Unmute)?.click();
    await settle();
    assert.equal(document.activeElement, rowButton(0, PopupRowClass.Unmute));
    rowButton(0, PopupRowClass.Unmute)?.click();
    await settle();
    assert.equal(document.activeElement, byId(PopupElementId.UnmuteAll));
  });

  it("shows the address of a tab without a title", async () => {
    const { deps } = setup([{ id: 5, muted: true, url: "https://untitled.example/page", windowId: 1 }], [5]);
    await initMutedList(deps);
    assert.deepEqual(rowTitles(), ["https://untitled.example/page"]);
  });

  it("ignores a render that finishes after a newer one", async () => {
    const { tabs, deps, setTracked } = setup(structuredClone(TABS), [1]);
    let hold: Promise<void> | undefined;
    let release = () => {};
    deps.tabs = {
      ...tabs,
      async get(tabId) {
        const gate = hold;
        if (gate) await gate;
        return tabs.get(tabId);
      },
    };
    await initMutedList(deps);

    hold = new Promise((resolve) => {
      release = resolve;
    });
    setTracked([1, 2]);
    await settle();
    hold = undefined;
    setTracked([2]);
    await settle();
    assert.deepEqual(rowTitles(), ["News"]);

    release();
    await settle();
    assert.deepEqual(rowTitles(), ["News"]);
  });

  it("follows the list as the background script changes it, keeping focus on the same tab", async () => {
    const { state, deps, setTracked } = setup(structuredClone(TABS), [1, 2]);
    await initMutedList(deps);
    rowButton(1, PopupRowClass.Unmute)?.focus();
    setTracked([2]);
    await settle();
    assert.deepEqual(rowTitles(), ["News"]);
    assert.equal(document.activeElement, rowButton(0, PopupRowClass.Unmute));

    setTracked([]);
    await settle();
    assert.equal(state.closed, 1);
  });

  it("ignores other storage changes", async () => {
    const { session, deps, onStorageChanged } = setup(structuredClone(TABS), [1]);
    await initMutedList(deps);
    session.data[TrackedList.GloballyMuted] = [];
    onStorageChanged.emit({ [TrackedList.AutoMuted]: { newValue: [] } }, "session");
    onStorageChanged.emit({ [TrackedList.GloballyMuted]: { newValue: [] } }, "local");
    await settle();
    assert.deepEqual(rowTitles(), ["Music"]);
  });

  it("switches to a tab and its window when its row is clicked", async () => {
    const { tabs, state, deps } = setup(structuredClone(TABS), [1, 4]);
    await initMutedList(deps);
    rowButton(1, PopupRowClass.Switch)?.click();
    await settle();
    assert.equal(tabs.tabs.find((t) => t.id === 4)?.active, true);
    assert.deepEqual(state.focusedWindows, [2]);
    assert.equal(state.closed, 1);
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2, 3, 4]);
  });

  it("asks the background script to restore all, then closes", async () => {
    const { state, deps } = setup(structuredClone(TABS), [1, 2]);
    await initMutedList(deps);
    byId<HTMLButtonElement>(PopupElementId.UnmuteAll).click();
    await settle();
    assert.equal(state.restoreRequests, 1);
    assert.equal(state.closed, 1);
  });
});

describe("tabHost", () => {
  it("shows the host of web pages only", () => {
    assert.equal(tabHost("https://www.example.com:8080/path"), "www.example.com:8080");
    assert.equal(tabHost("about:blank"), "");
    assert.equal(tabHost("not a url"), "");
    assert.equal(tabHost(undefined), "");
  });
});
