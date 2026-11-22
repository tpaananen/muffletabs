/**
 * The toolbar button's list. While "mute all" is active it lists the tabs it muted: each row switches to its tab
 * or unmutes it, and "Unmute all" restores them all. Otherwise it lists the unmuted tabs: each row switches to its
 * tab or mutes it, and "Mute all unmuted tabs" does what the button does without tab access. The background
 * script owns the list of muted tabs in storage.session; this page only reads it and follows its changes.
 */
import { readGloballyMuted } from "../lib/global-mute.ts";
import { LogContext, logError } from "../lib/log.ts";
import { MessageId } from "../lib/messages.ts";
import type { StorageArea } from "../lib/settings.ts";
import { StorageAreaName } from "../lib/settings-storage.ts";
import { TrackedList } from "../lib/tracked-tabs.ts";
import type { ValueOf } from "../lib/types.ts";
import { byId, select } from "../ui/dom.ts";
import type { StorageEvents } from "../ui/events.ts";
import type { Translate } from "../ui/i18n.ts";
import { PopupElementId, PopupRowClass } from "./elements.ts";

/** What the popup reads of a tab; title and url need the "tabs" permission, which the popup is only shown with. */
export interface PopupTab {
  id?: number;
  windowId?: number;
  index: number;
  title?: string;
  url?: string;
  favIconUrl?: string;
}

/** A tab the popup can switch to: one with an id. */
type OpenTab = PopupTab & { id: number };

/** What the list shows: the tabs "mute all" muted, to unmute, or the unmuted tabs, to mute. */
const ListMode = {
  Restore: "restore",
  Mute: "mute",
} as const;

type ListMode = ValueOf<typeof ListMode>;

export interface MutedListDeps {
  session: StorageArea;
  onStorageChanged: StorageEvents;
  tabs: {
    get(tabId: number): Promise<PopupTab>;
    query(queryInfo: { muted: boolean }): Promise<PopupTab[]>;
    update(tabId: number, updateProperties: { muted?: boolean; active?: boolean }): Promise<unknown>;
  };
  /** Calls the listener when a tab opens, closes, or its muting, title or address changes. */
  onTabsChanged(listener: () => void): void;
  windows: { update(windowId: number, updateInfo: { focused: boolean }): Promise<unknown> };
  /** Asks the background script to restore every tab, see restoreAllTabs(). */
  restoreAll(): Promise<unknown>;
  /** Asks the background script to mute every unmuted tab, see muteAllTabs(). */
  muteAll(): Promise<unknown>;
  /** Closes the popup. */
  close(): void;
  t: Translate;
}

/** The website shown under the title; nothing for pages such as about:blank. */
export function tabHost(url: string | undefined): string {
  if (!url) return "";
  try {
    const { protocol, host } = new URL(url);
    return protocol === "http:" || protocol === "https:" ? host : "";
  } catch {
    return "";
  }
}

/** The tab's icon address when the popup can load it: web or inline images, not Firefox's internal ones. */
export function tabFavicon(favIconUrl: string | undefined): string {
  if (!favIconUrl) return "";
  try {
    const { protocol } = new URL(favIconUrl);
    return protocol === "https:" || protocol === "data:" ? favIconUrl : "";
  } catch {
    return "";
  }
}

/** Tab strip order: by window, then by position in it. */
function inTabStripOrder(tabs: PopupTab[]): PopupTab[] {
  return tabs.sort((a, b) => (a.windowId ?? 0) - (b.windowId ?? 0) || a.index - b.index);
}

/** The tracked tabs that are still open, in tab strip order. */
async function readMutedTabs(deps: MutedListDeps): Promise<PopupTab[]> {
  const ids = await readGloballyMuted(deps.session);
  const results = await Promise.allSettled(ids.map((id) => deps.tabs.get(id)));
  return inTabStripOrder(results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : [])));
}

/** The tabs "mute all" muted while any of them is open, else the unmuted tabs. */
async function readList(deps: MutedListDeps): Promise<{ mode: ListMode; tabs: PopupTab[] }> {
  const muted = await readMutedTabs(deps);
  if (muted.length > 0) return { mode: ListMode.Restore, tabs: muted };
  return { mode: ListMode.Mute, tabs: inTabStripOrder(await deps.tabs.query({ muted: false })) };
}

/** The header button that acts on the whole list in this mode. */
function allButton(mode: ListMode): HTMLButtonElement {
  return byId<HTMLButtonElement>(mode === ListMode.Restore ? PopupElementId.UnmuteAll : PopupElementId.MuteAll);
}

async function switchToTab(deps: MutedListDeps, tab: OpenTab): Promise<void> {
  await deps.tabs.update(tab.id, { active: true });
  if (tab.windowId !== undefined) await deps.windows.update(tab.windowId, { focused: true });
  deps.close();
}

/**
 * After a row is removed, keeps keyboard focus in the list: on the next row's button, else the previous row's,
 * else the header's button for the whole list.
 */
function focusAfterRemoving(row: HTMLElement, mode: ListMode): void {
  const neighbour = row.nextElementSibling ?? row.previousElementSibling;
  const target = neighbour ? select<HTMLButtonElement>(neighbour, `.${rowActionClass(mode)}`) : allButton(mode);
  target.focus();
}

/** The class of the row's own button in this mode: Unmute or Mute. */
function rowActionClass(mode: ListMode): string {
  return mode === ListMode.Restore ? PopupRowClass.Unmute : PopupRowClass.Mute;
}

function createRow(deps: MutedListDeps, tab: OpenTab, mode: ListMode): HTMLElement {
  const template = byId<HTMLTemplateElement>(PopupElementId.MutedTabRow);
  const row = select<HTMLElement>(template.content.cloneNode(true) as DocumentFragment, "li");
  row.dataset.tabId = String(tab.id);
  const title = tab.title || tab.url || "";
  select(row, `.${PopupRowClass.Title}`).textContent = title;
  select(row, `.${PopupRowClass.Host}`).textContent = tabHost(tab.url);
  const favicon = select<HTMLImageElement>(row, `.${PopupRowClass.Favicon}`);
  const iconUrl = tabFavicon(tab.favIconUrl);
  if (iconUrl) {
    favicon.addEventListener("error", () => {
      favicon.hidden = true;
    });
    favicon.src = iconUrl;
    favicon.hidden = false;
  }

  const switchButton = select<HTMLButtonElement>(row, `.${PopupRowClass.Switch}`);
  switchButton.title = deps.t(MessageId.PopupSwitchToTab);
  switchButton.addEventListener("click", () => {
    switchToTab(deps, tab).catch(logError(LogContext.SwitchToTab));
  });

  // The template has both buttons; the row keeps the one for this mode.
  const restore = mode === ListMode.Restore;
  select(row, `.${restore ? PopupRowClass.Mute : PopupRowClass.Unmute}`).remove();
  const action = select<HTMLButtonElement>(row, `.${rowActionClass(mode)}`);
  action.setAttribute("aria-label", deps.t(restore ? MessageId.PopupUnmuteLabel : MessageId.PopupMuteLabel, title));
  action.addEventListener("click", () => {
    // Unmuted, the background script drops the tab from its list; muted, it is no longer unmuted. Either way
    // the popup then renders again.
    focusAfterRemoving(row, mode);
    row.remove();
    deps.tabs.update(tab.id, { muted: !restore }).catch(logError(restore ? LogContext.UnmuteTab : LogContext.MuteTab));
  });
  return row;
}

/** Which tab's button has keyboard focus, so it can get it back once the rows are made again. */
function focusedButton(list: HTMLElement): { tabId: string; className: string } | undefined {
  const active = document.activeElement;
  const row = active?.closest<HTMLElement>("li[data-tab-id]");
  const className = active?.classList[0];
  if (!row || !className || !list.contains(row) || !row.dataset.tabId) return undefined;
  return { tabId: row.dataset.tabId, className };
}

function restoreFocus(list: HTMLElement, focused: { tabId: string; className: string } | undefined): void {
  if (!focused) return;
  list.querySelector<HTMLElement>(`li[data-tab-id="${focused.tabId}"] .${focused.className}`)?.focus();
}

/** Fills the popup and keeps it in step with the list until it closes. */
export async function initMutedList(deps: MutedListDeps): Promise<void> {
  const list = byId<HTMLUListElement>(PopupElementId.MutedTabs);
  /** Only the latest render may fill the list, as renders can finish out of order. */
  let latest = 0;
  const render = async () => {
    const run = ++latest;
    const { mode, tabs } = await readList(deps);
    if (run !== latest) return;
    const restore = mode === ListMode.Restore;
    byId(PopupElementId.Heading).textContent = deps.t(restore ? MessageId.PopupHeading : MessageId.PopupHeadingUnmuted);
    byId(PopupElementId.UnmuteAll).hidden = !restore;
    byId(PopupElementId.MuteAll).hidden = restore || tabs.length === 0;
    byId(PopupElementId.NothingToMute).hidden = restore || tabs.length > 0;
    const focused = focusedButton(list);
    list.replaceChildren(...tabs.flatMap((tab) => (tab.id === undefined ? [] : [createRow(deps, { ...tab, id: tab.id }, mode)])));
    restoreFocus(list, focused);
  };
  const rerender = () => void render().catch(logError(LogContext.RenderPopup));

  byId<HTMLButtonElement>(PopupElementId.UnmuteAll).addEventListener("click", () => {
    deps
      .restoreAll()
      .then(() => deps.close())
      .catch(logError(LogContext.RestoreAllTabs));
  });
  byId<HTMLButtonElement>(PopupElementId.MuteAll).addEventListener("click", () => {
    deps
      .muteAll()
      .then(() => deps.close())
      .catch(logError(LogContext.MuteAllTabs));
  });
  deps.onStorageChanged.addListener((changes, areaName) => {
    if (areaName === StorageAreaName.Session && TrackedList.GloballyMuted in changes) rerender();
  });
  deps.onTabsChanged(rerender);
  await render();
}
