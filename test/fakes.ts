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
        .map((t) => ({ id: t.id, mutedInfo: { muted: t.muted } }));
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
