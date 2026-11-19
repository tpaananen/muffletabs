import type { RemovableStorageArea } from "../src/lib/settings.ts";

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

export interface FakeTab {
  id: number;
  muted: boolean;
  url?: string;
  active?: boolean;
  incognito?: boolean;
  cookieStoreId?: string;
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
          mutedInfo: { muted: t.muted },
          ...(t.cookieStoreId === undefined ? {} : { cookieStoreId: t.cookieStoreId }),
        }));
    },
    async update(tabId: number, { muted }: { muted: boolean }) {
      const tab = find(tabId);
      tab.muted = muted;
      return tab;
    },
    async get(tabId: number) {
      const { url, incognito = false, cookieStoreId } = find(tabId);
      return { incognito, ...(url === undefined ? {} : { url }), ...(cookieStoreId === undefined ? {} : { cookieStoreId }) };
    },
  };
}

export function mutedIds(tabs: FakeTab[]): number[] {
  return tabs.filter((t) => t.muted).map((t) => t.id);
}

export interface FakeMenuItem {
  contexts?: string[];
  title?: string;
  visible?: boolean;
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
  };
  return { menus, runtime };
}
