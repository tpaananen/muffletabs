import { DomainForm, type Exclusion } from "../src/lib/exclusions.ts";
import type { RemovableStorageArea } from "../src/lib/settings.ts";

export interface FakeTab {
  id: number;
  muted: boolean;
  url?: string;
  active?: boolean;
  incognito?: boolean;
  cookieStoreId?: string;
  title?: string;
  favIconUrl?: string;
  windowId?: number;
}

export interface FakeMenuItem {
  contexts?: string[];
  title?: string;
  type?: string;
  visible?: boolean;
  enabled?: boolean;
}

/** Website exceptions as stored, entered in their ASCII form. */
export function ascii(...patterns: string[]): Exclusion[] {
  return patterns.map((pattern) => ({ pattern, form: DomainForm.Ascii }));
}

/** Website exceptions as stored, entered in Unicode or taken from a tab's address. */
export function unicode(...patterns: string[]): Exclusion[] {
  return patterns.map((pattern) => ({ pattern, form: DomainForm.Unicode }));
}

export function fakeStorage(initial: Record<string, unknown> = {}): RemovableStorageArea & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = structuredClone(initial);
  const names = (keys?: null | string | string[] | Record<string, unknown>) =>
    keys == null ? Object.keys(data) : typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
  return {
    data,
    async get(keys?: null | string | string[] | Record<string, unknown>) {
      const result: Record<string, unknown> = {};
      for (const name of names(keys)) {
        if (name in data) result[name] = structuredClone(data[name]);
      }
      return result;
    },
    async set(items: Record<string, unknown>) {
      Object.assign(data, structuredClone(items));
    },
    async remove(keys: string | string[]) {
      for (const name of names(keys)) delete data[name];
    },
  };
}

/** A fake browser.tabs; ids listed in `closed` reject calls as if the tab had closed. */
export function fakeTabs(tabs: FakeTab[], closed = new Set<number>()) {
  const find = (tabId: number) => {
    const tab = tabs.find((t) => t.id === tabId);
    if (!tab || closed.has(tabId)) throw new Error(`Invalid tab ID: ${tabId}`);
    return tab;
  };
  return {
    tabs,
    closed,
    async query(queryInfo: { muted?: boolean; active?: boolean }) {
      return tabs
        .filter((t) => !closed.has(t.id))
        .filter((t) => queryInfo.muted === undefined || t.muted === queryInfo.muted)
        .filter((t) => queryInfo.active === undefined || !!t.active === queryInfo.active)
        .map((t) => ({
          id: t.id,
          index: tabs.indexOf(t),
          mutedInfo: { muted: t.muted },
          incognito: t.incognito ?? false,
          ...(t.url === undefined ? {} : { url: t.url }),
          ...(t.cookieStoreId === undefined ? {} : { cookieStoreId: t.cookieStoreId }),
          ...(t.title === undefined ? {} : { title: t.title }),
          ...(t.windowId === undefined ? {} : { windowId: t.windowId }),
          ...(t.favIconUrl === undefined ? {} : { favIconUrl: t.favIconUrl }),
        }));
    },
    async update(tabId: number, { muted, active }: { muted?: boolean; active?: boolean }) {
      const tab = find(tabId);
      if (muted !== undefined) tab.muted = muted;
      if (active) {
        for (const other of tabs) if (other.windowId === tab.windowId) other.active = other === tab;
      }
      return tab;
    },
    async get(tabId: number) {
      const { id, url, incognito = false, cookieStoreId, title, windowId, favIconUrl, muted } = find(tabId);
      return {
        id,
        index: tabs.indexOf(find(tabId)),
        incognito,
        mutedInfo: { muted },
        ...(url === undefined ? {} : { url }),
        ...(cookieStoreId === undefined ? {} : { cookieStoreId }),
        ...(title === undefined ? {} : { title }),
        ...(windowId === undefined ? {} : { windowId }),
        ...(favIconUrl === undefined ? {} : { favIconUrl }),
      };
    },
  };
}

export function mutedIds(tabs: FakeTab[]): number[] {
  return tabs.filter((t) => t.muted).map((t) => t.id);
}

/**
 * A fake browser.runtime and browser.menus. Like Firefox, create() reports an item that already exists
 * through runtime.lastError while its callback runs; `refreshes` counts menus.refresh() calls.
 */
export function fakeMenus(os = "linux", existing: Record<string, FakeMenuItem> = {}) {
  const items: Record<string, FakeMenuItem> = structuredClone(existing);
  const runtime: { lastError?: Error; getPlatformInfo(): Promise<{ os: string }> } = {
    async getPlatformInfo() {
      return { os };
    },
  };
  const menus = {
    items,
    refreshes: 0,
    create({ id, ...properties }: FakeMenuItem & { id: string }, callback: () => void) {
      queueMicrotask(() => {
        if (id in items) runtime.lastError = new Error(`ID already exists: ${id}`);
        else items[id] = properties;
        callback();
        delete runtime.lastError;
      });
      return id;
    },
    async update(id: string, properties: FakeMenuItem) {
      const item = items[id];
      if (!item) throw new Error(`Cannot find menu item with id ${id}`);
      Object.assign(item, properties);
    },
    async refresh() {
      menus.refreshes++;
    },
    async removeAll() {
      for (const id of Object.keys(items)) delete items[id];
    },
  };
  return { menus, runtime };
}

/** A fake browser.action that keeps what was last set, and every badge text in order. */
export function fakeAction() {
  const state = { text: "", title: "", popup: "", badges: [] as string[] };
  return {
    state,
    async setBadgeText({ text }: { text: string }) {
      state.text = text;
      state.badges.push(text);
    },
    async setTitle({ title }: { title: string }) {
      state.title = title;
    },
    async setPopup({ popup }: { popup: string }) {
      state.popup = popup;
    },
  };
}

/** permissions.contains() that answers whether "tabs" is granted. */
export function fakeTabsPermission(granted: boolean) {
  return {
    async contains({ permissions }: { permissions: string[] }) {
      return granted || !permissions.includes("tabs");
    },
  };
}
