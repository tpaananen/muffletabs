/**
 * Where the settings live: storage.sync while "Sync settings" is on (the default), storage.local while it
 * is off. The switch itself is kept per device in storage.local. Container exceptions and the shortcut
 * switch are always per device and do not follow it.
 */
import { LOOK_KEY, THEME_KEY } from "./appearance.ts";
import { migrateSettings, type RemovableStorageArea, SETTING_KEYS, type StorageArea } from "./settings.ts";

/** storage.local key of the switch; unset means on. */
export const SYNC_KEY = "syncSettings";

/** The keys that live in whichever storage the switch picks. */
export const SYNCED_KEYS: readonly string[] = [...SETTING_KEYS, LOOK_KEY, THEME_KEY];

/** storage.onChanged area names of the two storages the settings can be in. */
const SYNC_AREA = "sync";
const LOCAL_AREA = "local";

/** Whether a storage.onChanged event turned the switch. */
export function syncSwitchChanged(changes: Record<string, unknown>, areaName: string): boolean {
  return areaName === LOCAL_AREA && SYNC_KEY in changes;
}

export async function readSyncEnabled(local: Pick<StorageArea, "get">): Promise<boolean> {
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
 * After an update, moves settings that earlier versions kept in storage.local to storage.sync. With the
 * switch off the settings are meant to stay in storage.local, so there is nothing to move.
 */
export async function migrateSyncedSettings(local: RemovableStorageArea, sync: StorageArea): Promise<void> {
  if (await readSyncEnabled(local)) await migrateSettings(local, sync);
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
export function settingsChanged(changes: Record<string, unknown>, areaName: string, keys: readonly string[]): boolean {
  if (areaName !== SYNC_AREA && areaName !== LOCAL_AREA) return false;
  return keys.some((key) => key in changes) || syncSwitchChanged(changes, areaName);
}
