import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { TrackedList } from "../../src/lib/tracked-tabs.ts";
import { PopupElementId, PopupRowClass } from "../../src/popup/elements.ts";
import { initMutedList, type MutedListDeps, tabFavicon, tabHost } from "../../src/popup/muted-list.ts";
import { type FakeTab, fakeStorage, fakeTabs, mutedIds } from "../fakes.ts";
import { byId, fakeEvent, fakeStorageEvents, fakeT, settle } from "../options-page.ts";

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
  const state = { closed: 0, restoreRequests: 0, muteRequests: 0, focusedWindows: [] as number[] };
  const tabsChanged = fakeEvent<() => void>();
  const deps: MutedListDeps = {
    session,
    onStorageChanged,
    tabs,
    onTabsChanged: tabsChanged.addListener,
    windows: {
      async update(windowId) {
        state.focusedWindows.push(windowId);
      },
    },
    async restoreAll() {
      state.restoreRequests++;
    },
    async muteAll() {
      state.muteRequests++;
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
  return { tabs, session, state, deps, onStorageChanged, setTracked, tabsChanged };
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

  it("shows the heading and Unmute all for the tabs mute all muted", async () => {
    const { deps } = setup(structuredClone(TABS), [1]);
    await initMutedList(deps);
    assert.equal(byId(PopupElementId.Heading).textContent, "popupHeading");
    assert.equal(byId(PopupElementId.UnmuteAll).hidden, false);
    assert.equal(byId(PopupElementId.MuteAll).hidden, true);
    assert.equal(rowButton(0, PopupRowClass.Mute), null);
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
    assert.equal(state.closed, 0);
    assert.equal(byId(PopupElementId.Heading).textContent, "popupHeadingUnmuted");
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

describe("unmuted tabs popup", () => {
  beforeEach(loadPopup);

  const UNMUTED: FakeTab[] = [
    { id: 1, muted: false, title: "Other window", windowId: 2 },
    { id: 2, muted: true, title: "Muted by hand", windowId: 1 },
    { id: 3, muted: false, title: "Music", url: "https://music.example/", windowId: 1 },
    { id: 4, muted: false, title: "News", windowId: 1 },
  ];

  it("lists the unmuted tabs in tab strip order while mute all is not active", async () => {
    const { deps } = setup(structuredClone(UNMUTED), []);
    await initMutedList(deps);
    assert.deepEqual(rowTitles(), ["Music", "News", "Other window"]);
    assert.equal(byId(PopupElementId.Heading).textContent, "popupHeadingUnmuted");
    assert.equal(byId(PopupElementId.MuteAll).hidden, false);
    assert.equal(byId(PopupElementId.UnmuteAll).hidden, true);
    assert.equal(byId(PopupElementId.NothingToMute).hidden, true);
    assert.equal(rowButton(0, PopupRowClass.Unmute), null);
    assert.equal(rowButton(0, PopupRowClass.Mute)?.getAttribute("aria-label"), "popupMuteLabel(Music)");
  });

  it("lists the unmuted tabs when every tab mute all muted has closed", async () => {
    const { tabs, deps } = setup(structuredClone(UNMUTED), [9]);
    tabs.closed.add(9);
    await initMutedList(deps);
    assert.deepEqual(rowTitles(), ["Music", "News", "Other window"]);
  });

  it("mutes one tab, moves focus to the next row and follows the tab change", async () => {
    const { tabs, deps, tabsChanged } = setup(structuredClone(UNMUTED), []);
    await initMutedList(deps);
    rowButton(0, PopupRowClass.Mute)?.click();
    await settle();
    assert.deepEqual(mutedIds(tabs.tabs), [2, 3]);
    assert.deepEqual(rowTitles(), ["News", "Other window"]);
    assert.equal(document.activeElement, rowButton(0, PopupRowClass.Mute));

    tabsChanged.emit();
    await settle();
    assert.deepEqual(rowTitles(), ["News", "Other window"]);
    assert.equal(document.activeElement, rowButton(0, PopupRowClass.Mute));
  });

  it("moves focus to Mute all after muting the only tab, then says every tab is muted", async () => {
    const { deps, tabsChanged } = setup([{ id: 1, muted: false, title: "Only", windowId: 1 }], []);
    await initMutedList(deps);
    rowButton(0, PopupRowClass.Mute)?.click();
    await settle();
    assert.equal(document.activeElement, byId(PopupElementId.MuteAll));

    tabsChanged.emit();
    await settle();
    assert.deepEqual(rowTitles(), []);
    assert.equal(byId(PopupElementId.NothingToMute).hidden, false);
    assert.equal(byId(PopupElementId.MuteAll).hidden, true);
  });

  it("follows tabs that open", async () => {
    const { tabs, deps, tabsChanged } = setup(structuredClone(UNMUTED), []);
    await initMutedList(deps);
    tabs.tabs.push({ id: 5, muted: false, title: "New", windowId: 2 });
    tabsChanged.emit();
    await settle();
    assert.deepEqual(rowTitles(), ["Music", "News", "Other window", "New"]);
  });

  it("asks the background script to mute all, then closes", async () => {
    const { state, deps } = setup(structuredClone(UNMUTED), []);
    await initMutedList(deps);
    byId<HTMLButtonElement>(PopupElementId.MuteAll).click();
    await settle();
    assert.equal(state.muteRequests, 1);
    assert.equal(state.closed, 1);
  });

  it("switches to the list of tabs mute all muted once it is active", async () => {
    const { deps, setTracked } = setup(structuredClone(UNMUTED), []);
    await initMutedList(deps);
    setTracked([3]);
    await settle();
    assert.deepEqual(rowTitles(), ["Music"]);
    assert.equal(byId(PopupElementId.Heading).textContent, "popupHeading");
  });
});

describe("website icon", () => {
  beforeEach(loadPopup);

  const favicon = (index: number) => rows()[index]?.querySelector<HTMLImageElement>(`.${PopupRowClass.Favicon}`);

  it("shows the tab's icon before the website, hidden when the tab has none or Firefox's own", async () => {
    const tabs: FakeTab[] = [
      { id: 1, muted: false, title: "A", url: "https://a.example/", favIconUrl: "https://a.example/icon.png" },
      { id: 2, muted: false, title: "B", url: "https://b.example/" },
      { id: 3, muted: false, title: "C", url: "https://c.example/", favIconUrl: "chrome://global/skin/icons/info.svg" },
    ].map((tab) => ({ ...tab, windowId: 1 }));
    const { deps } = setup(tabs, []);
    await initMutedList(deps);
    assert.equal(favicon(0)?.hidden, false);
    assert.equal(favicon(0)?.getAttribute("src"), "https://a.example/icon.png");
    assert.equal(favicon(1)?.hidden, true);
    assert.equal(favicon(2)?.hidden, true);
  });
});

describe("tabFavicon", () => {
  it("accepts https and inline icons only", () => {
    assert.equal(tabFavicon("https://a.example/i.png"), "https://a.example/i.png");
    assert.equal(tabFavicon("data:image/png;base64,AA"), "data:image/png;base64,AA");
    assert.equal(tabFavicon("chrome://x/y.svg"), "");
    assert.equal(tabFavicon("http://a.example/i.png"), "");
    assert.equal(tabFavicon("nope"), "");
    assert.equal(tabFavicon(undefined), "");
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
