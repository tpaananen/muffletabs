/** The parts of browser events that the extension pages (options and popup) are given, so tests can pass fakes. */

/** The addListener() half of a browser event. */
export interface EventSource<Listener> {
  addListener(listener: Listener): void;
}

export type StorageChangeListener = (changes: Record<string, browser.storage.StorageChange>, areaName: string) => void;
export type StorageEvents = EventSource<StorageChangeListener>;
