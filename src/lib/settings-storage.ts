/**
 * Where the settings live: storage.sync while "Sync settings" is on (the default), storage.local while it
 * is off. The switch itself is kept per device in storage.local. Container exceptions and the shortcut
 * switch are always per device and do not follow it.
 */
import { LOOK_KEY, THEME_KEY } from "./appearance.ts";
import { type ReadableStorage, type RemovableStorageArea, SETTING_KEYS, type StorageArea } from "./settings.ts";
import type { ValueOf } from "./types.ts";

/** The changes a storage.onChanged event reports, by key. */
export type StorageChanges = Record<string, unknown>;

/** The area names storage.onChanged reports, by storage. */
export const StorageAreaName = {
  Local: "local",
  Sync: "sync",
  Session: "session",
} as const;

export type StorageAreaName = ValueOf<typeof StorageAreaName>;

/** storage.local key of the switch; unset means on. */
export const SYNC_KEY = "syncSettings";

/** The keys that live in whichever storage the switch picks. */
export const SYNCED_KEYS: readonly string[] = [...SETTING_KEYS, LOOK_KEY, THEME_KEY];

/** Whether a storage.onChanged event turned the switch. */
export function syncSwitchChanged(changes: StorageChanges, areaName: string): boolean {
  return areaName === StorageAreaName.Local && SYNC_KEY in changes;
}

export async function readSyncEnabled(local: ReadableStorage): Promise<boolean> {
  return (await local.get(SYNC_KEY))[SYNC_KEY] !== false;
}

/** A storage that reads and writes the settings wherever the switch says, checking it on each call. */
export function settingsStorage(local: StorageArea, sync: StorageArea): StorageArea {
  const area = async () => ((await readSyncEnabled(local)) ? sync : local);
  return {
    get: async (keys) => (await area()).get(keys),
    set: async (items) => (await area()).set(items),
  };
}

/**
 * Turns the switch. Off copies the synced settings to this device, so nothing changes on screen and other
 * devices are left alone. On takes the synced settings, like Firefox Sync does for a device that joins;
 * only when nothing has been synced yet are this device's settings uploaded. The switch is written last,
 * so its storage.onChanged comes once the settings are in place.
 */
export async function setSyncEnabled(local: RemovableStorageArea, sync: RemovableStorageArea, enabled: boolean): Promise<void> {
  if (enabled) {
    const synced = await sync.get([...SYNCED_KEYS]);
    if (Object.keys(synced).length === 0) {
      const own = await local.get([...SYNCED_KEYS]);
      if (Object.keys(own).length > 0) await sync.set(own);
    }
    await local.remove([...SYNCED_KEYS]);
    await local.set({ [SYNC_KEY]: true });
  } else {
    const synced = await sync.get([...SYNCED_KEYS]);
    if (Object.keys(synced).length > 0) await local.set(synced);
    await local.set({ [SYNC_KEY]: false });
  }
}

/**
 * Whether a storage.onChanged event may have changed any of `keys` in the settings storage: a change of
 * one of them in either storage, or a turn of the switch. A change in the storage not in use only costs
 * a re-read.
 */
export function settingsChanged(changes: StorageChanges, areaName: string, keys: readonly string[]): boolean {
  if (areaName !== StorageAreaName.Sync && areaName !== StorageAreaName.Local) return false;
  return keys.some((key) => key in changes) || syncSwitchChanged(changes, areaName);
}
