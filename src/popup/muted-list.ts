/**
 * The list of tabs "mute all" muted. Each row switches to its tab or unmutes it, and "Unmute all" restores them
 * all. The background script owns the list in storage.session; this page only reads it and follows its changes.
 */
import { readGloballyMuted } from "../lib/global-mute.ts";
import { LogContext, logError } from "../lib/log.ts";
import { MessageId } from "../lib/messages.ts";
import type { StorageArea } from "../lib/settings.ts";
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
}

/** A tab the popup can switch to: one with an id. */
type OpenTab = PopupTab & { id: number };

export interface MutedListDeps {
  session: StorageArea;
  onStorageChanged: StorageEvents;
  tabs: {
    get(tabId: number): Promise<PopupTab>;
    update(tabId: number, updateProperties: { muted?: boolean; active?: boolean }): Promise<unknown>;
  };
  windows: { update(windowId: number, updateInfo: { focused: boolean }): Promise<unknown> };
  /** Asks the background script to restore every tab, see restoreAllTabs(). */
  restoreAll(): Promise<unknown>;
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

/** The tracked tabs that are still open, in tab strip order. */
async function readMutedTabs(deps: MutedListDeps): Promise<PopupTab[]> {
  const ids = await readGloballyMuted(deps.session);
  const results = await Promise.allSettled(ids.map((id) => deps.tabs.get(id)));
  return results
    .flatMap((result) => (result.status === "fulfilled" ? [result.value] : []))
    .sort((a, b) => (a.windowId ?? 0) - (b.windowId ?? 0) || a.index - b.index);
}

async function switchToTab(deps: MutedListDeps, tab: OpenTab): Promise<void> {
  await deps.tabs.update(tab.id, { active: true });
  if (tab.windowId !== undefined) await deps.windows.update(tab.windowId, { focused: true });
  deps.close();
}

/** After a row is removed, keeps keyboard focus in the list: on the next row, else the previous, else "Unmute all". */
function focusAfterRemoving(row: HTMLElement): void {
  const neighbour = row.nextElementSibling ?? row.previousElementSibling;
  const target = neighbour ? select<HTMLButtonElement>(neighbour, `.${PopupRowClass.Unmute}`) : byId(PopupElementId.UnmuteAll);
  target.focus();
}

function createRow(deps: MutedListDeps, tab: OpenTab): HTMLElement {
  const template = byId<HTMLTemplateElement>(PopupElementId.MutedTabRow);
  const row = select<HTMLElement>(template.content.cloneNode(true) as DocumentFragment, "li");
  row.dataset.tabId = String(tab.id);
  const title = tab.title || tab.url || "";
  select(row, `.${PopupRowClass.Title}`).textContent = title;
  select(row, `.${PopupRowClass.Host}`).textContent = tabHost(tab.url);

  const switchButton = select<HTMLButtonElement>(row, `.${PopupRowClass.Switch}`);
  switchButton.title = deps.t(MessageId.PopupSwitchToTab);
  switchButton.addEventListener("click", () => {
    switchToTab(deps, tab).catch(logError(LogContext.SwitchToTab));
  });

  const unmute = select<HTMLButtonElement>(row, `.${PopupRowClass.Unmute}`);
  unmute.setAttribute("aria-label", deps.t(MessageId.PopupUnmuteLabel, title));
  unmute.addEventListener("click", () => {
    // The background script sees the tab unmuted and drops it from the list, which re-renders the popup.
    focusAfterRemoving(row);
    row.remove();
    deps.tabs.update(tab.id, { muted: false }).catch(logError(LogContext.UnmuteTab));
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
    const tabs = await readMutedTabs(deps);
    if (run !== latest) return;
    if (tabs.length === 0) {
      deps.close();
      return;
    }
    const focused = focusedButton(list);
    list.replaceChildren(...tabs.flatMap((tab) => (tab.id === undefined ? [] : [createRow(deps, { ...tab, id: tab.id })])));
    restoreFocus(list, focused);
  };

  byId<HTMLButtonElement>(PopupElementId.UnmuteAll).addEventListener("click", () => {
    deps
      .restoreAll()
      .then(() => deps.close())
      .catch(logError(LogContext.RestoreAllTabs));
  });
  deps.onStorageChanged.addListener((changes, areaName) => {
    if (areaName === "session" && TrackedList.GloballyMuted in changes) {
      render().catch(logError(LogContext.RenderPopup));
    }
  });
  await render();
}
