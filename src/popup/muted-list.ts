/**
 * The toolbar button's list, the Muffle-tracked tabs: the tabs "mute all" tracks, muted or not, and every other
 * unmuted tab. Each row switches to its tab or mutes or unmutes it. Muting a tab tracks it and unmuting keeps it
 * tracked, so a click only changes the row's button and never removes a row; a tab leaves the list only when
 * something else mutes it, such as the tab's speaker icon. While a tracked tab is muted the header offers
 * "Unmute all", which restores them and empties the list, else "Mute all unmuted tabs", which does what the button
 * does without tab access. The background script owns the list of tracked tabs in storage.session; this page only
 * reads it and follows its changes.
 */
import { readGloballyMuted } from "../lib/global-mute.ts";
import { LogContext, logError } from "../lib/log.ts";
import { MessageId } from "../lib/messages.ts";
import type { StorageArea } from "../lib/settings.ts";
import { StorageAreaName } from "../lib/settings-storage.ts";
import { TrackedList } from "../lib/tracked-tabs.ts";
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
  mutedInfo?: { muted: boolean };
}

/** A tab the popup can switch to: one with an id. */
type OpenTab = PopupTab & { id: number };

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
  /** Asks the background script to mute a tab and track it, see muteOneTab(). */
  muteTab(tabId: number): Promise<unknown>;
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

/** The tracked tabs that are still open. */
async function readTrackedTabs(deps: MutedListDeps): Promise<PopupTab[]> {
  const ids = await readGloballyMuted(deps.session);
  const results = await Promise.allSettled(ids.map((id) => deps.tabs.get(id)));
  return results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
}

/** The tracked tabs and every other unmuted tab, in tab strip order. */
async function readList(deps: MutedListDeps): Promise<PopupTab[]> {
  const [tracked, unmuted] = await Promise.all([readTrackedTabs(deps), deps.tabs.query({ muted: false })]);
  const trackedIds = new Set(tracked.map((tab) => tab.id));
  return inTabStripOrder([...tracked, ...unmuted.filter((tab) => !trackedIds.has(tab.id))]);
}

async function switchToTab(deps: MutedListDeps, tab: OpenTab): Promise<void> {
  await deps.tabs.update(tab.id, { active: true });
  if (tab.windowId !== undefined) await deps.windows.update(tab.windowId, { focused: true });
  deps.close();
}

function createRow(deps: MutedListDeps, tab: OpenTab): HTMLElement {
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

  // The template has both buttons; the row keeps Unmute for a muted tab and Mute for an unmuted one.
  const muted = tab.mutedInfo?.muted ?? false;
  select(row, `.${muted ? PopupRowClass.Mute : PopupRowClass.Unmute}`).remove();
  const action = select<HTMLButtonElement>(row, `.${PopupRowClass.Action}`);
  action.setAttribute("aria-label", deps.t(muted ? MessageId.PopupUnmuteLabel : MessageId.PopupMuteLabel, title));
  // Either way the tab stays in the list: unmuted it stays tracked, muted it is tracked. The popup renders again
  // once Firefox reports the change, and the row then has the other button.
  action.addEventListener("click", () => {
    if (muted) deps.tabs.update(tab.id, { muted: false }).catch(logError(LogContext.UnmuteTab));
    else deps.muteTab(tab.id).catch(logError(LogContext.MuteTab));
  });
  return row;
}

/**
 * Which tab's button has keyboard focus, so it can get it back once the rows are made again. Mute and Unmute count
 * as the same button, as a row swaps one for the other when its tab is muted or unmuted.
 */
function focusedButton(list: HTMLElement): { tabId: string; className: string } | undefined {
  const active = document.activeElement;
  const row = active?.closest<HTMLElement>("li[data-tab-id]");
  const className = active?.classList.contains(PopupRowClass.Action) ? PopupRowClass.Action : active?.classList[0];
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
    const tabs = await readList(deps);
    if (run !== latest) return;
    // Only tracked tabs can be muted here, so a muted row means "mute all" is active and can be restored; else
    // the header offers to mute all, as the toolbar button's shortcut then does.
    const anyMuted = tabs.some((tab) => tab.mutedInfo?.muted);
    byId(PopupElementId.UnmuteAll).hidden = !anyMuted;
    byId(PopupElementId.MuteAll).hidden = anyMuted || tabs.length === 0;
    byId(PopupElementId.NothingToMute).hidden = tabs.length > 0;
    byId(PopupElementId.TrackingHint).hidden = tabs.length === 0;
    const focused = focusedButton(list);
    list.replaceChildren(...tabs.flatMap((tab) => (tab.id === undefined ? [] : [createRow(deps, { ...tab, id: tab.id })])));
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
