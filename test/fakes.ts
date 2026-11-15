import type { GlobalMuteDeps } from "../src/lib/global-mute.ts";
import type { StorageArea } from "../src/lib/settings.ts";

export function fakeStorage(initial: Record<string, unknown> = {}): StorageArea & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = structuredClone(initial);
  return {
    data,
    async get(keys?: null | string | string[] | Record<string, unknown>) {
      const names = keys == null ? Object.keys(data) : typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      const result: Record<string, unknown> = {};
      for (const name of names) {
        if (name in data) result[name] = structuredClone(data[name]);
      }
      return result;
    },
    async set(items: Record<string, unknown>) {
      Object.assign(data, structuredClone(items));
    },
  };
}

export interface FakeTab {
  id: number;
  muted: boolean;
}

/** A fake browser.tabs; ids listed in `closed` reject updates as if the tab had closed. */
export function fakeTabs(tabs: FakeTab[], closed = new Set<number>()) {
  return {
    tabs,
    closed,
    async query({ muted }: { muted: boolean }) {
      return tabs.filter((t) => t.muted === muted).map((t) => ({ id: t.id }));
    },
    async update(tabId: number, { muted }: { muted: boolean }) {
      const tab = tabs.find((t) => t.id === tabId);
      if (!tab || closed.has(tabId)) throw new Error(`Invalid tab ID: ${tabId}`);
      tab.muted = muted;
      return tab;
    },
  } satisfies GlobalMuteDeps["tabs"] & Record<string, unknown>;
}

export function mutedIds(tabs: FakeTab[]): number[] {
  return tabs.filter((t) => t.muted).map((t) => t.id);
}
